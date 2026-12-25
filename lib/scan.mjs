// lib/scan.mjs —— 只读扫描 ~/.codex 各资产类别（纯 Node fs，无 host 依赖）
//
// 核心升级（v1.0.0）：
//   1. 递归扫描 sessions/（不限目录层级），同时识别 .jsonl 与 Codex 0.179.0+ 默认的 .jsonl.zst，
//      并统计 archived_sessions/；
//   2. 识别 memories/ 与 memories_v2/、memories_1.sqlite 与 memories_v2_1.sqlite；
//   3. 识别 Windows Junction / 软链真实路径（realPath）；
//   4. 敏感凭据文件仅报告存在，绝不读取内容。

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseCodexConfig } from './config.mjs'
import { buildMcpPlan } from './mcp.mjs'
import { resolveRealPathSafe } from './paths.mjs'

// 敏感/凭据文件清单（只报告存在，不读取凭据内容）
const SECRET_FILES = ['auth.json', '.codex-global-state.json', 'chrome-native-hosts.json', 'chrome-native-hosts-v2.json']

const ROLLOUT_PLAIN_RE = /^rollout-.*\.jsonl$/i
const ROLLOUT_ZST_RE = /^rollout-.*\.jsonl\.zst$/i

/** 递归统计目录内 rollout 会话文件（支持 .jsonl 与 .jsonl.zst） */
function walkRollouts(dir, stats) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      walkRollouts(p, stats)
    } else if (ROLLOUT_PLAIN_RE.test(e.name)) {
      stats.plainCount++
      try { stats.bytes += statSync(p).size } catch { /* ignore */ }
    } else if (ROLLOUT_ZST_RE.test(e.name)) {
      stats.zstCount++
      try { stats.bytes += statSync(p).size } catch { /* ignore */ }
    }
  }
}

/**
 * 扫描 Codex 配置根（零副作用）。
 * @param {string} codexHome
 * @returns {{ items: Array, warnings: string[], sessionCount: number, sessionStats: object, realPath: string }}
 */
export function scanCodexHome(codexHome) {
  const items = []
  const warnings = []
  const realPath = resolveRealPathSafe(codexHome)
  const configPath = join(codexHome, 'config.toml')

  // 主配置
  let parsed = null
  if (existsSync(configPath)) {
    parsed = parseCodexConfig(readFileSync(configPath, 'utf8'))
    const serverCount = Object.keys(parsed.config.mcpServers ?? {}).length
    const providerCount = Object.keys(parsed.config.modelProviders ?? {}).length
    items.push({
      kind: 'config',
      name: 'config.toml',
      status: 'previewed',
      note: `model=${parsed.config.model ?? '?'} provider=${parsed.config.modelProvider ?? '?'} ` +
            `mcpServers=${serverCount} providers=${providerCount} ` +
            `projects=${Object.keys(parsed.config.projects ?? {}).length}`,
    })
    if (parsed.partial.length) {
      warnings.push(`config.toml 有 ${parsed.partial.length} 处未识别字段（仅部分解析）：${parsed.partial.slice(0, 5).join(', ')}${parsed.partial.length > 5 ? '...' : ''}`)
    }
  } else {
    warnings.push(`未找到 ${configPath}，请确认 Codex 配置位置（可用 codexHome 参数或 CODEX_HOME 环境变量）`)
  }

  // MCP 计划统计
  if (parsed) {
    const plan = buildMcpPlan(parsed.config, { excludeRuntime: true })
    const disabledCount = Object.values(plan.excludedReasons ?? {}).filter((r) => r === 'disabled').length
    const runtimeCount = Object.values(plan.excludedReasons ?? {}).filter((r) => r === 'runtime').length
    items.push({
      kind: 'mcp',
      name: 'mcp_servers',
      status: 'previewed',
      note: `可镜像 ${plan.plan.length} 个服务器（排除运行时 ${runtimeCount} 个${disabledCount ? `、已禁用 ${disabledCount} 个` : ''}），检测敏感值 ${plan.maskedCount} 处`,
    })
  }

  // 技能
  const skillsDir = join(codexHome, 'skills')
  if (existsSync(skillsDir)) {
    const names = readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
    items.push({
      kind: 'skill',
      name: 'skills',
      status: 'previewed',
      note: `${names.length} 个技能目录：${names.slice(0, 8).join(', ')}${names.length > 8 ? '...' : ''}`,
    })
  }

  // 全局指令
  for (const f of ['AGENTS.md', 'instructions.md']) {
    const p = join(codexHome, f)
    if (existsSync(p)) {
      items.push({ kind: 'instruction', name: f, status: 'previewed', note: `${statSync(p).size} bytes` })
    }
  }

  // 记忆（同时探测 memories/、memories_v2/、memories_1.sqlite、memories_v2_1.sqlite）
  const memDir = join(codexHome, 'memories')
  const memV2Dir = join(codexHome, 'memories_v2')
  const memDb = join(codexHome, 'memories_1.sqlite')
  const memV2Db = join(codexHome, 'memories_v2_1.sqlite')
  if (existsSync(memDir) || existsSync(memV2Dir) || existsSync(memDb) || existsSync(memV2Db)) {
    const parts = []
    if (existsSync(memDir)) parts.push('memories/')
    if (existsSync(memV2Dir)) parts.push('memories_v2/')
    if (existsSync(memDb)) parts.push(`memories_1.sqlite (${(statSync(memDb).size / 1024).toFixed(0)} KB)`)
    if (existsSync(memV2Db)) parts.push(`memories_v2_1.sqlite (${(statSync(memV2Db).size / 1024).toFixed(0)} KB)`)
    items.push({ kind: 'memory', name: 'memories', status: 'previewed', note: parts.join(' · ') })
  }

  // 会话（递归支持 .jsonl 与 .jsonl.zst，以及 archived_sessions）
  const sessionStats = { plainCount: 0, zstCount: 0, archivedCount: 0, bytes: 0 }
  const sessDir = join(codexHome, 'sessions')
  if (existsSync(sessDir)) {
    walkRollouts(sessDir, sessionStats)
  }
  const archDir = join(codexHome, 'archived_sessions')
  if (existsSync(archDir)) {
    const archStats = { plainCount: 0, zstCount: 0, bytes: 0 }
    walkRollouts(archDir, archStats)
    sessionStats.archivedCount = archStats.plainCount + archStats.zstCount
  }
  const sessionCount = sessionStats.plainCount + sessionStats.zstCount
  if (existsSync(sessDir) || sessionStats.archivedCount > 0) {
    const fmtBreakdown = sessionStats.zstCount > 0
      ? `（.jsonl: ${sessionStats.plainCount} · .jsonl.zst: ${sessionStats.zstCount}${sessionStats.archivedCount ? ` · 归档: ${sessionStats.archivedCount}` : ''}）`
      : (sessionStats.archivedCount ? `（含归档 ${sessionStats.archivedCount}）` : '')
    items.push({
      kind: 'session',
      name: 'sessions',
      status: 'previewed',
      note: `${sessionCount} 个 rollout 文件${fmtBreakdown}，约 ${(sessionStats.bytes / 1024 / 1024).toFixed(1)} MB`,
    })
  }

  // 敏感资产（只报告存在）
  for (const f of SECRET_FILES) {
    if (existsSync(join(codexHome, f))) {
      items.push({
        kind: 'secret',
        name: f,
        status: 'skipped',
        note: f === '.codex-global-state.json'
          ? '状态文件：不迁移凭据（仅在工作区归组时只读解析非工作区列表）'
          : '凭据文件：绝不读取、绝不迁移',
      })
    }
  }

  return { items, warnings, sessionCount, sessionStats, realPath }
}
