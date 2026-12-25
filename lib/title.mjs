// lib/title.mjs —— Codex 导入会话的标题回填与坏帧修复（兼容 DSH v4 与 Codex .jsonl.zst）
//
// 核心修复（v1.0.0）：
//   1. 修复 planTitleBackfill 第 231 行误传 opts.codexHome 导致未传参时 TypeError 崩溃的 Bug；
//   2. 修复 readCodexTitleIndex 缺失 updated_at 时后写未覆盖的问题；
//   3. firstUserQuestionFromRollout 支持无缝读取 Codex 0.179.0+ 的 .jsonl.zst 压缩 rollout；
//   4. scanTitleBackfillStandalone / repairBadTitleFrames 兼容 DSH v4 文件名 session(.vN).jsonl(.zstd)?
//      与 4 字节 zstd magic 及 CRLF 换行截断；
//   5. 写入标题后记录台账，对齐 DSH v4 session/title 规范（source.kind='user', messageSeqs: []）。

import { existsSync, readdirSync, readFileSync, statSync, truncateSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import {
  isDshSessionLogFile,
  isZstdBuffer,
  readSessionLog,
  readZstdOrPlainText,
  scanZstdFrames,
} from './sessionlog.mjs'
import { appendLedger } from './ledger.mjs'
import { makeReport } from './report.mjs'
import { resolveCodexHome } from './paths.mjs'

const TITLE_MAX_LEN = 80
const TITLE_ELLIPSIS = '…'

/** 发现坏标题事件时的修复引导 */
export const REPAIR_HINT =
  '检测到损坏的 session/title 事件（误带 surfaceOp，导致会话无法打开）：请先执行 codex2dsh repair-titles --apply（CLI，需在 DSH 外运行），再重新回填标题'

/** 归一化标题文本（空/纯空白返回 ''） */
export function normalizeTitle(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ')
  if (!t) return ''
  return t.length <= TITLE_MAX_LEN ? t : t.slice(0, TITLE_MAX_LEN - TITLE_ELLIPSIS.length) + TITLE_ELLIPSIS
}

/**
 * 读取 ~/.codex/session_index.jsonl → Map<id, thread_name>。
 * 同一 id 多条记录时取 updated_at 最新；缺失 updated_at 时后写覆盖。
 */
export function readCodexTitleIndex(codexHome) {
  const map = new Map()
  if (!codexHome) return map
  const path = join(codexHome, 'session_index.jsonl')
  if (!existsSync(path)) return map
  let text = ''
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return map
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    if (!rec || typeof rec.id !== 'string' || !rec.id) continue
    const name = typeof rec.thread_name === 'string' ? rec.thread_name.trim() : ''
    if (!name) continue
    const cur = typeof rec.updated_at === 'string' ? rec.updated_at : ''
    const prev = map.get(rec.id)
    if (prev === undefined || !prev.at || !cur || cur >= prev.at) {
      map.set(rec.id, { name, at: cur })
    }
  }
  const clean = new Map()
  for (const [k, v] of map) clean.set(k, v.name)
  return clean
}

/** harness 注入的指令文件（AGENTS.md / CLAUDE.md）判定 */
export function looksLikeInstructionsInjection(text) {
  const t = String(text ?? '')
  if (/^#\s+(?:AGENTS|CLAUDE)\.md\s+instructions\b/i.test(t)) return true
  if (t.includes('<INSTRUCTIONS>')) return true
  return false
}

/** 从 rollout 文本提取「首条真实提问」 */
export function firstUserQuestionFromRolloutText(text) {
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    if (!rec || rec.type !== 'response_item' || !rec.payload) continue
    const p = rec.payload
    if (p.type !== 'message' || p.role !== 'user' || !Array.isArray(p.content)) continue
    const parts = []
    for (const block of p.content) {
      if (block && block.type === 'input_text' && typeof block.text === 'string') {
        if (!block.text.startsWith('<')) parts.push(block.text)
      }
    }
    const joined = parts.join('\n').trim()
    if (!joined) continue
    if (looksLikeInstructionsInjection(joined)) continue
    const title = normalizeTitle(joined)
    if (title) return title
  }
  return null
}

/** 从 rollout 文件提取首条真实提问（自动兼容 .jsonl 与 .jsonl.zst） */
export function firstUserQuestionFromRollout(rolloutPath) {
  if (!rolloutPath) return null
  const candidates = [rolloutPath]
  if (rolloutPath.endsWith('.jsonl') && !existsSync(rolloutPath)) {
    candidates.push(rolloutPath + '.zst')
  }
  for (const p of candidates) {
    if (!existsSync(p)) continue
    try {
      return firstUserQuestionFromRolloutText(readZstdOrPlainText(p))
    } catch {
      continue
    }
  }
  return null
}

/** 从会话事件里定位 codex 导入标记并解析标题 */
export function resolveImportedTitle(events, opts = {}) {
  if (!Array.isArray(events) || events.length === 0) return null
  const imp = events.find((e) => e && e.type === 'session/imported' && e.data && e.data.tool === 'codex')
  if (!imp) return null
  const sourceId = typeof imp.data.sourceId === 'string' ? imp.data.sourceId : null
  const sourcePath = typeof imp.data.sourcePath === 'string' ? imp.data.sourcePath : null
  if (sourceId && opts.index && opts.index.get(sourceId)) {
    return { title: opts.index.get(sourceId), source: 'index', sourceId, sourcePath }
  }
  const question = firstUserQuestionFromRollout(sourcePath)
  if (question) return { title: question, source: 'rollout', sourceId, sourcePath }
  return { title: null, source: null, sourceId, sourcePath }
}

/**
 * 构造 session/title 追加事件（严格符合 DSH v4 规范：messageSeqs 为空当且仅当 source.kind='user'，不带 surfaceOp）。
 */
export function buildTitleEvent(events, title, time = Date.now()) {
  return {
    type: 'session/title',
    seq: Array.isArray(events) ? events.length : 0,
    time,
    data: { title, messageSeqs: [], source: { kind: 'user' } },
  }
}

/** 是否「坏标题事件」：session/title 非法携带 surfaceOp */
export function isBadTitleEvent(event) {
  return !!(event && event.type === 'session/title' && event.surfaceOp !== undefined)
}

/** 会话是否已带 session/title 事件 */
export function hasTitleEvent(events) {
  return Array.isArray(events) && events.some((e) => e && e.type === 'session/title')
}

/** 写后刷新投影缓存（界面立即显示新标题） */
async function warmProjection(ctx, sessionId) {
  try {
    const pc = ctx && typeof ctx.get === 'function' ? ctx.get('sessionProjectionCache') : null
    if (pc && typeof pc.coldSnapshot === 'function') await pc.coldSnapshot(sessionId)
  } catch { /* ignore */ }
}

/** 标题回填主流程（host 内：工具 / 面板 / 导入后自动补） */
export async function planTitleBackfill(ctx, opts = {}) {
  const { dryRun = false, sessionIds = null, ledgerDir } = opts
  const codexHome = opts.codexHome || resolveCodexHome()
  const sp = ctx && typeof ctx.get === 'function' ? ctx.get('sessionPersistence') : null
  if (!sp || typeof sp.list !== 'function' || typeof sp.readFrom !== 'function' || typeof sp.append !== 'function') {
    return makeReport({
      ok: false,
      error: 'sessionPersistence 不可用：标题回填只能在 DSH 宿主内执行',
      warnings: ['sessionPersistence 不可用（需要 list + readFrom + append）：标题回填只能在 DSH 宿主内执行（面板「修复标题」或 codex2dsh_fix_titles 工具）'],
    })
  }
  const index = readCodexTitleIndex(codexHome)
  let headers = []
  try {
    headers = await sp.list()
  } catch (err) {
    const msg = 'sessionPersistence.list 失败: ' + String((err && err.message) || err)
    return makeReport({ ok: false, error: msg, warnings: [msg] })
  }
  const targets = Array.isArray(sessionIds) && sessionIds.length > 0
    ? headers.filter((h) => h && sessionIds.includes(h.id))
    : headers

  const items = []
  const warnings = []
  const skipped = {}
  const titleSources = { index: 0, rollout: 0 }
  let migrated = 0

  const addSkip = (id, reason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1
    items.push({ kind: 'session', name: id, status: 'skipped', note: reason })
  }

  for (const h of targets) {
    const id = h && h.id
    if (!id) continue
    try {
      const sessions = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null
      if (sessions && typeof sessions.get === 'function' && sessions.get(id)) {
        addSkip(id, 'live')
        continue
      }
      const { events } = await sp.readFrom(id, 0)
      if (!Array.isArray(events) || events.length === 0) {
        addSkip(id, 'empty-log')
        continue
      }
      const resolved = resolveImportedTitle(events, { index })
      if (!resolved) {
        addSkip(id, 'not-codex-import')
        continue
      }
      const bad = events.find(isBadTitleEvent)
      if (bad) {
        addSkip(id, 'bad-title-event')
        if (!warnings.includes(REPAIR_HINT)) warnings.push(REPAIR_HINT)
        continue
      }
      if (hasTitleEvent(events)) {
        addSkip(id, 'has-title')
        continue
      }
      if (!resolved.title) {
        addSkip(id, 'no-title-source')
        continue
      }
      if (dryRun) {
        items.push({ kind: 'session', name: id, status: 'previewed', note: `将补标题（${resolved.source}）：${resolved.title}` })
        continue
      }
      await sp.append(id, [buildTitleEvent(events, resolved.title)])
      await warmProjection(ctx, id)
      migrated++
      titleSources[resolved.source] = (titleSources[resolved.source] ?? 0) + 1
      items.push({ kind: 'session', name: id, status: 'migrated', note: `标题（${resolved.source}）：${resolved.title}` })
    } catch (err) {
      addSkip(id, 'error:' + String((err && err.message) || err))
    }
  }

  if (!dryRun && migrated > 0 && ledgerDir) {
    appendLedger(ledgerDir, {
      tool: 'codex2dsh_fix_titles',
      source: join(codexHome, 'session_index.jsonl'),
      target: 'DSH sessionPersistence',
      status: 'migrated',
      note: `migrated=${migrated}`,
    })
  }
  if (dryRun) warnings.push('dry-run：仅预览，未写盘')
  const report = makeReport({ items, warnings, previewed: dryRun, ledgerPath: ledgerDir })
  report.titleSources = titleSources
  report.skipped = skipped
  report.dryRun = dryRun
  return report
}

/** 递归收集 DSH 会话日志文件（兼容 v1..v4 与 .zstd/明文） */
function collectSessionLogs(sessionsRoot) {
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
      if (e.isDirectory()) {
        walk(p)
      } else if (isDshSessionLogFile(e.name)) {
        try {
          if (statSync(p).isFile()) logs.push(p)
        } catch { /* ignore */ }
      }
    }
  }
  walk(sessionsRoot)
  return logs
}

/** 只读扫描版标题回填计划（CLI / 独立面板用，零副作用） */
export async function scanTitleBackfillStandalone(codexHome, sessionsRoot) {
  const index = readCodexTitleIndex(codexHome)
  const logs = collectSessionLogs(sessionsRoot)
  const planned = []
  let already = 0
  let unavailable = 0
  for (const logPath of logs) {
    try {
      const { events } = readSessionLog(logPath)
      const resolved = resolveImportedTitle(events, { index })
      if (!resolved) continue
      if (hasTitleEvent(events)) {
        already++
        continue
      }
      if (!resolved.title) {
        unavailable++
        continue
      }
      planned.push({
        sessionId: logPath.split(/[\\/]/).slice(-2)[0],
        title: resolved.title,
        source: resolved.source,
        logPath,
      })
    } catch {
      unavailable++
    }
  }
  planned.sort((a, b) => a.sessionId.localeCompare(b.sessionId))
  return { total: logs.length, planned, already, unavailable }
}

/** 修复坏标题事件（截断末帧/末行坏标题，兼容 zstd 4 字节 magic 与 CRLF） */
export async function repairBadTitleFrames(sessionsRoot, opts = {}) {
  const { dryRun = true } = opts
  const logs = collectSessionLogs(sessionsRoot)
  const repaired = []
  const skipped = []

  for (const path of logs) {
    const sessionId = path.split(/[\\/]/).slice(-2)[0]
    try {
      const buf = readFileSync(path)
      let truncateTo = null
      let reason = null
      if (isZstdBuffer(buf)) {
        const { frames } = scanZstdFrames(buf)
        if (frames.length === 0) {
          reason = 'no-frames'
        } else {
          const last = frames[frames.length - 1]
          const text = zstdDecompressSync(buf.subarray(last.start, last.end)).toString('utf8')
          const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
          let ev = null
          try {
            ev = lines.length === 1 ? JSON.parse(lines[0]) : null
          } catch {
            ev = null
          }
          if (lines.length === 1 && ev && isBadTitleEvent(ev)) truncateTo = last.start
          else reason = lines.length === 1 ? 'last-frame-not-bad-title' : 'last-frame-multi-line'
        }
      } else {
        const text = buf.toString('utf8')
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
        if (lines.length < 2) {
          reason = 'single-line'
        } else {
          let ev = null
          try {
            ev = JSON.parse(lines[lines.length - 1])
          } catch {
            ev = null
          }
          if (ev && isBadTitleEvent(ev)) {
            // 跳过末尾可能存在的 \r\n，回溯找到倒数第二行结尾的 \n
            let endIdx = buf.length - 1
            while (endIdx >= 0 && (buf[endIdx] === 0x0a || buf[endIdx] === 0x0d)) endIdx--
            const nl = buf.lastIndexOf(0x0a, endIdx)
            truncateTo = nl === -1 ? 0 : nl + 1
          } else {
            reason = 'last-line-not-bad-title'
          }
        }
      }
      if (truncateTo === null) {
        skipped.push({ path, reason: reason || 'unknown' })
        continue
      }
      if (dryRun) {
        repaired.push({ sessionId, path, truncateTo })
        continue
      }
      truncateSync(path, truncateTo)
      repaired.push({ sessionId, path, truncateTo })
    } catch (err) {
      skipped.push({ path, reason: 'error:' + String((err && err.message) || err) })
    }
  }
  return { scanned: logs.length, repaired, skipped, dryRun }
}
