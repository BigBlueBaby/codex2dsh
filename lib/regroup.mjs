// lib/regroup.mjs —— 已导入 Codex 会话的工作区归组修复
//
// 核心升级（v1.0.0）：
//   1. rewriteSessionCwd 改用「临时文件 + rename」原子替换，并按 DSH 规范为 zstd 帧开启 checksum；
//   2. moveSessionDir 支持跨盘 EXDEV 回退（cpSync + rmSync），失败时自动回滚 header.cwd；
//   3. 兼容 DSH v4 会话日志文件名（session(.vN).jsonl(.zstd)?）与 4 字节 zstd magic；
//   4. scanRegroupStandalone 校验目标目录存在性，且失败分支统一返回数组 applied: []。

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { constants as zlibConstants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { isDshSessionLogFile, isZstdBuffer, readSessionLog, scanZstdFrames } from './sessionlog.mjs'
import { appendLedger } from './ledger.mjs'
import { makeReport } from './report.mjs'
import { resolveCodexHome, resolveDshHome } from './paths.mjs'

/** 规范化路径用于比较：正反斜杠统一为 /、折叠重复分隔符、小写、去 \\?\ 前缀 */
export function normalizePathForCompare(p) {
  return String(p ?? '')
    .replace(/^\\\\\?\\/, '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
}

/** 读取 ~/.codex/.codex-global-state.json（仅读取非工作区映射与工作区根，容错缺失/损坏） */
export function readCodexGlobalState(codexHome) {
  const empty = { projectless: new Set(), hintsRoot: null, workspaceRoots: [], workspaceLabels: {} }
  const path = join(codexHome, '.codex-global-state.json')
  if (!existsSync(path)) return empty
  let gs
  try {
    gs = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return empty
  }
  const projectless = new Set()
  if (Array.isArray(gs['projectless-thread-ids'])) {
    for (const id of gs['projectless-thread-ids']) if (typeof id === 'string' && id) projectless.add(id)
  }
  const hints = gs['thread-workspace-root-hints'] && typeof gs['thread-workspace-root-hints'] === 'object'
    ? gs['thread-workspace-root-hints'] : {}
  const counts = new Map()
  for (const v of Object.values(hints)) {
    if (typeof v === 'string' && v) counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  let hintsRoot = null
  for (const [path0, n] of counts) {
    if (hintsRoot === null || n > counts.get(hintsRoot)) hintsRoot = path0
  }
  const roots = new Set()
  const projects = gs['local-projects'] && typeof gs['local-projects'] === 'object' ? gs['local-projects'] : {}
  for (const p of Object.values(projects)) {
    if (p && Array.isArray(p.rootPaths)) for (const r of p.rootPaths) if (typeof r === 'string' && r) roots.add(r)
  }
  if (Array.isArray(gs['electron-saved-workspace-roots'])) {
    for (const r of gs['electron-saved-workspace-roots']) if (typeof r === 'string' && r) roots.add(r)
  }
  const workspaceLabels = gs['electron-workspace-root-labels'] && typeof gs['electron-workspace-root-labels'] === 'object'
    ? gs['electron-workspace-root-labels'] : {}
  return {
    projectless,
    hintsRoot,
    workspaceRoots: [...roots].map((r) => normalizePathForCompare(r)),
    workspaceLabels,
  }
}

/** 分类一个 codex 会话 */
export function classifyCodexSession(session, state) {
  if (!session || !state) return 'other'
  const sourceId = session.sourceId
  if (sourceId && state.projectless.has(sourceId)) return 'projectless'
  const cwd = normalizePathForCompare(session.cwd)
  if (!cwd) return 'other'
  if (state.hintsRoot && (cwd === normalizePathForCompare(state.hintsRoot) || cwd.startsWith(normalizePathForCompare(state.hintsRoot) + '/'))) {
    return 'projectless'
  }
  if (state.workspaceRoots.some((r) => cwd === r || cwd.startsWith(r + '/'))) return 'workspace'
  return 'other'
}

/** 归组目标目录：参数 > hints 众数根 > $DSH_HOME/codex2dsh-non-workspace */
export function resolveRegroupTargetDir(state, opts = {}) {
  if (opts.regroupDir) return opts.regroupDir
  if (state && state.hintsRoot) return state.hintsRoot
  return join(opts.dshHome || resolveDshHome(), 'codex2dsh-non-workspace')
}

/** DSH projectKey(cwd)：路径可读化目录名（对齐 dsh-session-persistence-jsonl） */
export function projectKey(cwd) {
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0')
      separatorRun = false
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`
}

/** 原子写入文件（同目录临时文件 + rename） */
function atomicWriteFile(filePath, contentBuffer) {
  const tmp = join(dirname(filePath), `.codex2dsh-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`)
  writeFileSync(tmp, contentBuffer)
  renameSync(tmp, filePath)
}

/** 压缩 zstd 帧（遵循 DSH 0.3 checksum 校验和规范） */
function compressZstdWithChecksum(buf) {
  const params = zlibConstants?.ZSTD_c_checksumFlag !== undefined
    ? { [zlibConstants.ZSTD_c_checksumFlag]: 1 }
    : undefined
  return params ? zstdCompressSync(buf, { params }) : zstdCompressSync(buf)
}

/**
 * 原子重写会话日志的 header.cwd（zstd 第一帧 / 明文第一行），其余事件帧原样保留。
 */
export function rewriteSessionCwd(logPath, newCwd) {
  const buf = readFileSync(logPath)
  if (isZstdBuffer(buf)) {
    const { frames } = scanZstdFrames(buf)
    if (frames.length === 0) return false
    const headerFrame = frames[0]
    const parsed = JSON.parse(zstdDecompressSync(buf.subarray(headerFrame.start, headerFrame.end)).toString('utf8'))
    if (!parsed || typeof parsed !== 'object') return false
    const next = { ...parsed, cwd: newCwd }
    const newHeader = compressZstdWithChecksum(Buffer.from(JSON.stringify(next) + '\n'))
    atomicWriteFile(logPath, Buffer.concat([newHeader, buf.subarray(headerFrame.end)]))
    return true
  }
  const nl = buf.indexOf(0x0a)
  if (nl === -1) return false
  const parsed = JSON.parse(buf.subarray(0, nl).toString('utf8').replace(/\r$/, ''))
  if (!parsed || typeof parsed !== 'object') return false
  const next = { ...parsed, cwd: newCwd }
  atomicWriteFile(logPath, Buffer.concat([Buffer.from(JSON.stringify(next) + '\n'), buf.subarray(nl + 1)]))
  return true
}

/**
 * 把会话日志目录从旧 projectKey 目录移动到新 cwd 对应的目录（跨盘 EXDEV 自动安全复制再清理）。
 */
export function moveSessionDir(logPath, newCwd) {
  const oldDir = dirname(logPath)
  const sessionsRoot = dirname(dirname(oldDir))
  const newParent = join(sessionsRoot, projectKey(newCwd))
  const target = join(newParent, oldDir.split(/[\\/]/).pop())
  if (target === oldDir) return { ok: true, oldDir, newDir: target }
  try {
    mkdirSync(newParent, { recursive: true })
    try {
      renameSync(oldDir, target)
    } catch (err) {
      if (err && err.code === 'EXDEV') {
        cpSync(oldDir, target, { recursive: true })
        rmSync(oldDir, { recursive: true, force: true })
      } else {
        throw err
      }
    }
    return { ok: true, oldDir, newDir: target }
  } catch (err) {
    return { ok: false, oldDir, newDir: target, error: String((err && err.message) || err) }
  }
}

/** 原子执行「重写 header.cwd + 移动目录」，若移动失败自动回滚原始日志 */
function rewriteAndMoveSafe(logPath, targetDir) {
  const originalBuf = readFileSync(logPath)
  const rewrote = rewriteSessionCwd(logPath, targetDir)
  if (!rewrote) return { ok: false, stage: 'rewrite', error: 'rewrite-failed' }
  const move = moveSessionDir(logPath, targetDir)
  if (!move.ok) {
    try {
      atomicWriteFile(logPath, originalBuf)
    } catch { /* 尽力回滚 */ }
    return { ok: false, stage: 'move', error: move.error }
  }
  return { ok: true, newDir: move.newDir }
}

/** 归组修复主流程（host 内：工具 / 面板） */
export async function planRegroup(ctx, opts = {}) {
  const { dryRun = true, ledgerDir } = opts
  const codexHome = opts.codexHome || resolveCodexHome()
  const sp = ctx && typeof ctx.get === 'function' ? ctx.get('sessionPersistence') : null
  if (!sp || typeof sp.list !== 'function' || typeof sp.readFrom !== 'function') {
    const msg = 'sessionPersistence 不可用（需要 list + readFrom）：归组修复只能在 DSH 宿主内执行（工具或面板）或由 CLI 执行'
    return makeReport({ ok: false, error: msg, warnings: [msg] })
  }
  const state = readCodexGlobalState(codexHome)
  const targetDir = resolveRegroupTargetDir(state, { regroupDir: opts.regroupDir })
  if (typeof targetDir !== 'string' || !targetDir) {
    const msg = '无法确定非工作区归组目录（无 hints 根且未传 regroupDir）'
    return makeReport({ ok: false, error: msg, warnings: [msg] })
  }
  if (!existsSync(targetDir) || !statSync(targetDir).isDirectory()) {
    const msg = `归组目标目录不存在或不是目录：${targetDir}（请先创建或传 --dir）`
    return makeReport({ ok: false, error: msg, warnings: [msg] })
  }
  const targetNorm = normalizePathForCompare(targetDir)

  let headers = []
  try {
    headers = await sp.list()
  } catch (err) {
    const msg = 'sessionPersistence.list 失败: ' + String((err && err.message) || err)
    return makeReport({ ok: false, error: msg, warnings: [msg] })
  }

  const items = []
  const warnings = []
  const skipped = {}
  let regrouped = 0
  const sessionsSvc = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null

  const addSkip = (id, reason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1
    items.push({ kind: 'session', name: id, status: 'skipped', note: reason })
  }

  for (const h of headers) {
    const id = h && h.id
    if (!id) continue
    try {
      if (sessionsSvc && typeof sessionsSvc.get === 'function' && sessionsSvc.get(id)) {
        addSkip(id, 'live')
        continue
      }
      const { events } = await sp.readFrom(id, 0)
      const imp = Array.isArray(events) ? events.find((e) => e && e.type === 'session/imported' && e.data && e.data.tool === 'codex') : undefined
      if (!imp) {
        addSkip(id, 'not-codex-import')
        continue
      }
      const sourceId = typeof imp.data.sourceId === 'string' ? imp.data.sourceId : null
      const cls = classifyCodexSession({ sourceId, cwd: h.cwd }, state)
      if (cls !== 'projectless') {
        addSkip(id, cls === 'workspace' ? 'workspace-session' : 'unclassified')
        continue
      }
      const cwdNorm = normalizePathForCompare(h.cwd)
      if (cwdNorm === targetNorm) {
        addSkip(id, 'already-regrouped')
        continue
      }
      if (!h.cwd) {
        addSkip(id, 'no-cwd')
        continue
      }
      const note = `归组：${h.cwd} → ${targetDir}`
      if (dryRun) {
        items.push({ kind: 'session', name: id, status: 'previewed', note })
        continue
      }
      let logPath = null
      try {
        const located = sp.locate ? sp.locate(h) : null
        if (located && typeof located.path === 'string') logPath = located.path
      } catch {
        logPath = null
      }
      if (!logPath || !existsSync(logPath)) {
        addSkip(id, 'log-not-found')
        continue
      }
      const res = rewriteAndMoveSafe(logPath, targetDir)
      if (!res.ok) {
        if (res.stage === 'move') {
          items.push({ kind: 'session', name: id, status: 'invalid', note: `目录移动失败（已自动回滚 header.cwd）：${res.error}` })
          warnings.push(`会话 ${id} 目录移动失败（${res.error}），已回滚原 header.cwd`)
        } else {
          addSkip(id, 'rewrite-failed')
        }
        continue
      }
      regrouped++
      items.push({ kind: 'session', name: id, status: 'migrated', note: `已归组：${h.cwd} → ${targetDir}` })
    } catch (err) {
      addSkip(id, 'error:' + String((err && err.message) || err))
    }
  }

  if (!dryRun && regrouped > 0 && ledgerDir) {
    appendLedger(ledgerDir, {
      tool: 'codex2dsh_regroup_sessions',
      source: codexHome,
      target: targetDir,
      status: 'migrated',
      note: `regrouped=${regrouped}`,
    })
  }
  if (dryRun) warnings.push('dry-run：仅预览，未写盘')
  if (!dryRun && regrouped > 0) {
    warnings.push(`已移动 ${regrouped} 个会话的日志目录并改写 header.cwd；请重启 DSH 让 workspaceRegistry 与 projectionCache 重建成组`)
  }
  const report = makeReport({ items, warnings, previewed: dryRun, ledgerPath: ledgerDir })
  report.regroupDir = targetDir
  report.regrouped = regrouped
  report.skipped = skipped
  report.dryRun = dryRun
  return report
}

/** 只读/执行扫描版归组（CLI / 独立面板用） */
export async function scanRegroupStandalone(codexHome, sessionsRoot, opts = {}) {
  const { dryRun = true } = opts
  const state = readCodexGlobalState(codexHome)
  const targetDir = resolveRegroupTargetDir(state, { regroupDir: opts.regroupDir })
  if (!targetDir) {
    return { scanned: 0, planned: [], applied: [], skipped: [], dryRun, regroupDir: null, warnings: ['无法确定归组目录'] }
  }
  if (!dryRun && (!existsSync(targetDir) || !statSync(targetDir).isDirectory())) {
    return {
      scanned: 0,
      planned: [],
      applied: [],
      skipped: [],
      dryRun,
      regroupDir: targetDir,
      warnings: [`归组目标目录不存在或不是目录：${targetDir}（请先创建或传 --dir）`],
    }
  }
  const targetNorm = normalizePathForCompare(targetDir)
  const logs = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (isDshSessionLogFile(e.name)) logs.push(p)
    }
  }
  walk(sessionsRoot)

  const planned = []
  const applied = []
  const skipped = []
  for (const logPath of logs) {
    try {
      const { header, events } = readSessionLog(logPath)
      const imp = events.find((e) => e && e.type === 'session/imported' && e.data && e.data.tool === 'codex')
      if (!imp) continue
      const sourceId = typeof imp.data.sourceId === 'string' ? imp.data.sourceId : null
      const cls = classifyCodexSession({ sourceId, cwd: header.cwd }, state)
      if (cls !== 'projectless') continue
      const cwdNorm = normalizePathForCompare(header.cwd)
      if (cwdNorm === targetNorm) continue
      const sessionId = logPath.split(/[\\/]/).slice(-2)[0]
      if (dryRun) {
        planned.push({ sessionId, sourceId, oldCwd: header.cwd, newCwd: targetDir })
        continue
      }
      const res = rewriteAndMoveSafe(logPath, targetDir)
      if (!res.ok) {
        skipped.push({ path: logPath, reason: `${res.stage}-failed:${res.error}` })
        continue
      }
      applied.push({ sessionId, sourceId, oldCwd: header.cwd, newCwd: targetDir })
    } catch (err) {
      skipped.push({ path: logPath, reason: 'error:' + String((err && err.message) || err) })
    }
  }
  return { scanned: logs.length, planned, applied, skipped, dryRun, regroupDir: targetDir }
}
