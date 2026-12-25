// lib/delegate.mjs —— 会话迁移委托（Codex sessions → dsh-chat-import）
//
// 核心升级（v1.0.0）：
//   1. scanSessions 递归支持 Codex 0.179.0+ 的 .jsonl.zst 与经典 .jsonl，返回分类统计；
//   2. 新增 stageZstSessions：按需将 .jsonl.zst 增量无损解压到暂存目录（绝不改动源文件），
//      解决 dsh-chat-import 暂未识别 .zst 扩展名时漏掉 97%+ 会话的问题；
//   3. 兼容 dsh-chat-import v0.8.0 ~ v0.26.4+ 的 import_chat 分发器、chatImport 服务与旧版 import_codex；
//   4. 报告项名称如实反映实际委托工具（import_chat / import_codex），不再硬编码。

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { appendLedger } from './ledger.mjs'
import { makeReport } from './report.mjs'
import { planTitleBackfill } from './title.mjs'
import { readZstdOrPlainText } from './sessionlog.mjs'
import { resolveSessionsStagingDir } from './paths.mjs'

const ROLLOUT_PLAIN_RE = /^rollout-.*\.jsonl$/i
const ROLLOUT_ZST_RE = /^rollout-.*\.jsonl\.zst$/i

/** 从 rollout 文件名提取时间戳 */
function extractTsFromName(name) {
  const m = /rollout-(\d{4}-\d{2}-\d{2})T(\d{2}-\d{2}-\d{2})/.exec(name) || /rollout-(\d{8})-(\d{6})/.exec(name)
  if (!m) return null
  return m[1].includes('-')
    ? `${m[1]} ${m[2].replace(/-/g, ':')}`
    : `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)} ${m[2].slice(0, 2)}:${m[2].slice(2, 4)}:${m[2].slice(4, 6)}`
}

/** 只读统计会话规模（同时支持 .jsonl 与 .jsonl.zst） */
export function scanSessions(codexHome) {
  const root = join(codexHome, 'sessions')
  const archRoot = join(codexHome, 'archived_sessions')
  let count = 0
  let plainCount = 0
  let zstCount = 0
  let archivedCount = 0
  let bytes = 0
  const ts = []

  const walk = (dir, isArchived = false) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        walk(p, isArchived)
      } else if (ROLLOUT_PLAIN_RE.test(e.name) || ROLLOUT_ZST_RE.test(e.name)) {
        const isZst = ROLLOUT_ZST_RE.test(e.name)
        if (isArchived) {
          archivedCount++
        } else {
          count++
          if (isZst) zstCount++
          else plainCount++
          try { bytes += statSync(p).size } catch { /* ignore */ }
          const t = extractTsFromName(e.name)
          if (t) ts.push(t)
        }
      }
    }
  }

  if (existsSync(root)) walk(root, false)
  if (existsSync(archRoot)) walk(archRoot, true)
  ts.sort()
  return {
    count,
    plainCount,
    zstCount,
    archivedCount,
    bytes,
    firstTs: ts[0] ?? null,
    lastTs: ts[ts.length - 1] ?? null,
  }
}

/**
 * 将 Codex sessions/ 下的 .jsonl.zst（及普通 .jsonl）增量解压/同步到只读暂存目录，
 * 供仅匹配 .jsonl 的导入器使用（绝不修改源目录，按 mtime 幂等跳过已解压文件）。
 */
export function stageZstSessions(codexHome, stagingDir, opts = {}) {
  const root = join(codexHome, 'sessions')
  const out = { staged: 0, skipped: 0, failed: 0, stagingDir, errors: [] }
  if (!existsSync(root)) return out
  const limit = Number.isFinite(opts.limit) && opts.limit > 0 ? opts.limit : Number.POSITIVE_INFINITY

  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (out.staged >= limit) return
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        walk(p)
      } else if (ROLLOUT_ZST_RE.test(e.name)) {
        const rel = relative(root, p).replace(/\.zst$/i, '')
        const dst = join(stagingDir, rel)
        try {
          const srcStat = statSync(p)
          if (existsSync(dst) && statSync(dst).mtimeMs >= srcStat.mtimeMs) {
            out.skipped++
            continue
          }
          const text = readZstdOrPlainText(p)
          mkdirSync(dirname(dst), { recursive: true })
          writeFileSync(dst, text, 'utf8')
          out.staged++
        } catch (err) {
          out.failed++
          if (out.errors.length < 10) out.errors.push(`${rel}: ${err.message}`)
        }
      }
    }
  }
  walk(root)
  return out
}

/**
 * 探测 dsh-chat-import 的会话导入工具（返回 { tool, kind } 或 null）。
 */
export function findImportCodex(ctx) {
  const tools = ctx?.tools
  if (!tools) return null
  const get = typeof tools.get === 'function'
    ? (n) => tools.get(n) ?? null
    : (n) => (Array.isArray(tools.registered) ? tools.registered.find((t) => t.name === n) ?? null : null)
  const chat = get('import_chat')
  if (chat && typeof chat.execute === 'function') {
    const formatSchema = chat.parameters && typeof chat.parameters === 'object' ? chat.parameters.format : undefined
    const formats = Array.isArray(formatSchema?.enum) ? formatSchema.enum : null
    if (!formats || formats.includes('codex')) return { tool: chat, kind: 'import_chat' }
    return null
  }
  const legacy = get('import_codex')
  if (legacy && typeof legacy.execute === 'function') return { tool: legacy, kind: 'import_codex' }
  return null
}

/** 委托调用（import_chat 分发器带 format:'codex'；旧版 import_codex 直调） */
export async function callImportCodex(tool, codexHome, args = {}) {
  const impl = tool && typeof tool.tool === 'object' && tool.tool !== null ? tool.tool : tool
  const kind = tool && typeof tool === 'object' && tool.kind ? tool.kind : 'import_codex'
  if (!impl || typeof impl.execute !== 'function') return null
  const base = {
    path: args.sessionsPath || join(codexHome, 'sessions'),
    ...(args.preview ? { preview: true } : {}),
    ...(args.budget ? { budget: args.budget } : {}),
    ...(args.restamp ? { restamp: true } : {}),
  }
  return kind === 'import_chat'
    ? await impl.execute({ format: 'codex', ...base })
    : await impl.execute(base)
}

/**
 * 预览/执行会话迁移。
 * @param {string} codexHome
 * @param {object} ctx host 上下文
 * @param {object} [opts] { preview?, budget?, restamp?, stageZst?, stagingDir?, dshHome?, ledgerDir? }
 */
export async function planSessionsMigration(codexHome, ctx, opts = {}) {
  const stats = scanSessions(codexHome)
  const items = []
  const warnings = []

  if (stats.count === 0) {
    items.push({ kind: 'session', name: 'sessions', status: 'skipped', note: '未发现 rollout-*.jsonl / .jsonl.zst 会话文件' })
    return makeReport({ items, previewed: true })
  }

  const importTool = findImportCodex(ctx)
  const range = stats.firstTs && stats.lastTs ? `${stats.firstTs.slice(0, 10)} ~ ${stats.lastTs.slice(0, 10)}` : '未知'
  const fmtInfo = stats.zstCount > 0
    ? `（.jsonl: ${stats.plainCount}，.jsonl.zst: ${stats.zstCount}${stats.archivedCount ? `，归档: ${stats.archivedCount}` : ''}）`
    : ''
  items.push({
    kind: 'session',
    name: 'sessions',
    status: 'previewed',
    note: `${stats.count} 个 rollout 文件${fmtInfo}，约 ${(stats.bytes / 1024 / 1024).toFixed(1)} MB（${range}）`,
  })

  if (stats.zstCount > 0 && !opts.stageZst) {
    warnings.push(
      `检测到 ${stats.zstCount} 个 Codex 新版压缩会话（.jsonl.zst）；当前部分 dsh-chat-import 版本仅识别 .jsonl，可勾选「自动解压 .jsonl.zst 暂存导入」（stageZst: true）确保不漏导`,
    )
  }

  if (!importTool) {
    items.push({
      kind: 'session',
      name: 'delegation',
      status: 'skipped',
      note: '未检测到会话导入工具（import_chat / import_codex，dsh-chat-import 未安装或当前在宿主外运行）；请先执行：dsh plugin --profile <profile> add dsh-chat-import',
    })
    warnings.push('会话导入依赖 dsh-chat-import 的 import_chat（format: codex）工具，当前未安装或处于宿主外环境')
    return makeReport({ items, previewed: true, warnings })
  }

  let sessionsPath = join(codexHome, 'sessions')
  if (!opts.preview && opts.stageZst && stats.zstCount > 0) {
    const stagingDir = opts.stagingDir || resolveSessionsStagingDir(opts.dshHome)
    const staged = stageZstSessions(codexHome, stagingDir)
    items.push({
      kind: 'session',
      name: 'zst-staging',
      status: staged.failed > 0 && staged.staged === 0 ? 'invalid' : 'migrated',
      target: stagingDir,
      note: `已暂存解压 ${staged.staged} 个 .jsonl.zst（跳过 ${staged.skipped}，失败 ${staged.failed}）`,
    })
    if (staged.errors.length) {
      warnings.push(`部分 .jsonl.zst 解压失败：${staged.errors.slice(0, 3).join('；')}`)
    }
    sessionsPath = stagingDir
  }

  if (opts.preview) {
    try {
      const result = await callImportCodex(importTool, codexHome, { preview: true, sessionsPath })
      if (result) {
        items.push({ kind: 'session', name: importTool.kind, status: 'previewed', note: '委托预览完成（结果见导入器返回）' })
      }
    } catch (err) {
      warnings.push(`委托预览调用失败：${err.message}`)
    }
    return makeReport({ items, previewed: true, warnings })
  }

  // 正式委托
  let result
  try {
    result = await callImportCodex(importTool, codexHome, {
      budget: opts.budget,
      restamp: opts.restamp,
      sessionsPath,
    })
  } catch (err) {
    return makeReport({
      ok: false,
      error: `${importTool.kind} 委托调用异常：${err.message}`,
      items,
      warnings: [...warnings, `${importTool.kind} 委托调用异常：${err.message}`],
    })
  }

  if (!result) {
    return makeReport({
      ok: false,
      error: `${importTool.kind} 调用失败或未返回结果`,
      items,
      warnings: [...warnings, `${importTool.kind} 调用失败或未返回结果`],
    })
  }

  const importedIds = []
  if (Array.isArray(result.sessionIds)) importedIds.push(...result.sessionIds)
  else if (typeof result.sessionId === 'string') importedIds.push(result.sessionId)
  if (Array.isArray(result.results)) {
    for (const item of result.results) {
      if (item && typeof item.sessionId === 'string' && (item.status === 'imported' || item.status === 'appended')) {
        importedIds.push(item.sessionId)
      }
    }
  }
  const imported = typeof result.imported === 'number' ? result.imported : importedIds.length
  items.push({
    kind: 'session',
    name: importTool.kind,
    status: 'delegated',
    note: `已委托导入：${imported} 个会话${result.summary && typeof result.summary === 'object' ? `（summary: ${JSON.stringify(result.summary).slice(0, 120)}）` : ''}`,
  })

  // 标题回填（best-effort；不额外重复写台账）
  if (importedIds.length > 0 && ctx && typeof ctx.get === 'function') {
    try {
      const fix = await planTitleBackfill(ctx, { codexHome, sessionIds: importedIds })
      if (fix && fix.ok !== false) {
        items.push({
          kind: 'session',
          name: 'title-backfill',
          status: fix.summary.migrated > 0 ? 'migrated' : 'skipped',
          note: `已补标题 ${fix.summary.migrated} 个（索引 ${fix.titleSources?.index ?? 0} / 首问 ${fix.titleSources?.rollout ?? 0}${fix.skipped && fix.skipped['has-title'] ? `，已有标题跳过 ${fix.skipped['has-title']}` : ''}）`,
        })
      } else if (fix && fix.warnings.length > 0) {
        items.push({ kind: 'session', name: 'title-backfill', status: 'skipped', note: fix.warnings[0] })
      }
    } catch (err) {
      items.push({ kind: 'session', name: 'title-backfill', status: 'skipped', note: '标题回填失败（不影响导入）：' + String((err && err.message) || err) })
    }
  }

  // 非工作区会话提示（best-effort）
  if (importedIds.length > 0) {
    try {
      const { readCodexGlobalState } = await import('./regroup.mjs')
      const state = readCodexGlobalState(codexHome)
      const nonWorkspace = importedIds.filter((id) =>
        typeof id === 'string' && id.startsWith('import-') && state.projectless.has(id.slice('import-'.length)),
      ).length
      if (nonWorkspace > 0) {
        items.push({
          kind: 'session',
          name: 'non-workspace',
          status: 'skipped',
          note: `${nonWorkspace} 个新导入会话属于 Codex 非工作区：请运行「整理工作区」（codex2dsh regroup --apply）归入统一 DSH 工作区，再重启 DSH 生效`,
        })
      }
    } catch { /* ignore */ }
  }

  if (opts.ledgerDir) {
    appendLedger(opts.ledgerDir, {
      tool: 'migrate_codex_sessions',
      source: sessionsPath,
      target: `DSH 会话（${importTool.kind}）`,
      status: 'delegated',
      note: `imported=${imported}`,
    })
  }
  return makeReport({ items, warnings, ledgerPath: opts.ledgerDir })
}

/** 兼容旧导出名 */
export const delegateSessions = planSessionsMigration
