// lib/doctor.mjs —— 体检（迁移前后健康检查，精准去重 + 真实落盘核验 + 容错台账）
//
// 核心升级（v1.0.0）：
//   1. 使用 readLedgerSafe，台账损坏时友好警告而不崩溃；
//   2. 技能计数按 target 去重，且直接核对磁盘目标目录（~/.dsh/skills 与 ~/.agents/skills）；
//   3. 检测 DSH profile MCP 合并（含 local-bundles）、dsh-mnemon、.jsonl.zst 会话占比。

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { scanCodexHome } from './scan.mjs'
import { analyzeSkills } from './skills.mjs'
import { readLedgerSafe } from './ledger.mjs'
import { makeReport } from './report.mjs'
import { scanProfileMcpMerge } from './verify.mjs'
import { resolveAgentsHome, resolveDshHome, resolveMnemonRoot } from './paths.mjs'

const CATEGORY_TOOL = {
  mcp: 'migrate_codex_mcp',
  skills: 'migrate_codex_skills',
  instructions: 'migrate_codex_instructions',
  memory: 'migrate_codex_memory',
  config: 'migrate_codex_config',
  sessions: 'migrate_codex_sessions',
}

/**
 * 迁移体检（只读、零副作用）。
 * @param {string} codexHome
 * @param {object} [opts] { ledgerDir?, dshHome?, agentsHome? }
 */
export async function runDoctor(codexHome, opts = {}) {
  const hasExplicitDshHome = Boolean(opts.dshHome)
  const dshHome = opts.dshHome || resolveDshHome()
  const agentsHome = opts.agentsHome || resolveAgentsHome()
  const { items: scanItems, warnings, sessionStats, realPath } = scanCodexHome(codexHome)
  const ledgerState = opts.ledgerDir ? readLedgerSafe(opts.ledgerDir) : { entries: [], corrupted: false, error: null }
  const ledger = ledgerState.entries
  if (ledgerState.corrupted) {
    warnings.push(`迁移台账 ledger.json 损坏（${ledgerState.error}）；下次写入时会自动备份重建`)
  }
  if (realPath && realPath !== codexHome) {
    warnings.push(`检测到 CODEX_HOME 为软链/Junction：${codexHome} → ${realPath}（已自动兼容真实路径）`)
  }

  const items = []
  const byTool = {}
  for (const t of Object.values(CATEGORY_TOOL)) {
    byTool[t] = ledger.filter((e) => e.tool === t).length
  }

  // 1) 主配置
  const hasConfig = scanItems.some((i) => i.kind === 'config' && i.status !== 'skipped')
  if (hasConfig) {
    const migrated = byTool.migrate_codex_mcp > 0 || byTool.migrate_codex_config > 0
    items.push({
      kind: 'config',
      name: 'config.toml',
      status: migrated ? 'migrated' : 'skipped',
      note: migrated ? '已生成迁移产物（见台账）' : '未迁移：可运行 MCP 镜像与配置建议生成',
    })
  }

  // 2) MCP（结合台账；仅当显式传入 dshHome 时才核对 profile 实态，避免单测隔离环境误读本机 ~/.dsh）
  const mcpItem = scanItems.find((i) => i.kind === 'mcp')
  if (mcpItem) {
    const profiles = hasExplicitDshHome ? scanProfileMcpMerge(dshHome) : []
    const activeProfiles = profiles.filter((p) => p.merged)
    const migrated = byTool.migrate_codex_mcp > 0 || activeProfiles.length > 0
    items.push({
      kind: 'mcp',
      name: 'mcp_servers',
      status: migrated ? 'migrated' : 'skipped',
      note: activeProfiles.length > 0
        ? `DSH profile 已加载 MCP（${activeProfiles.map((p) => `${p.profile}:${p.mergeMode}`).join(', ')}）`
        : byTool.migrate_codex_mcp > 0
          ? `已生成镜像（台账 ${byTool.migrate_codex_mcp} 次）；尚未挂载到 DSH profile，推荐使用「安装为独立 Local Bundle」`
          : '未迁移：运行 MCP 迁移生成镜像或安装为独立 Local Bundle',
    })
  }

  // 3) 技能（按唯一源/目标去重 + 显式 dshHome/agentsHome 时核对磁盘）
  const skillsDir = join(codexHome, 'skills')
  const skillEntries = await analyzeSkills(skillsDir)
  const candidates = skillEntries.filter((e) => e.status === 'ok')
  if (candidates.length > 0) {
    const ledgerSkillTargets = new Set(
      ledger.filter((e) => e.tool === 'migrate_codex_skills' && e.target).map((e) => e.target),
    )
    const onDiskCount = hasExplicitDshHome
      ? candidates.filter((c) =>
          existsSync(join(dshHome, 'skills', c.name, 'SKILL.md')) ||
          existsSync(join(agentsHome, 'skills', c.name, 'SKILL.md')) ||
          existsSync(join(dshHome, 'skills', `${c.name}-codex`, 'SKILL.md')) ||
          existsSync(join(agentsHome, 'skills', `${c.name}-codex`, 'SKILL.md')),
        ).length
      : 0
    const effective = Math.max(onDiskCount, Math.min(ledgerSkillTargets.size, candidates.length))
    items.push({
      kind: 'skill',
      name: 'skills',
      status: effective >= candidates.length ? 'migrated' : 'skipped',
      note: effective >= candidates.length
        ? `已迁移 ${candidates.length} 个候选技能`
        : `候选技能 ${candidates.length} 个，已落盘/台账 ${effective} 个；可运行技能迁移补齐`,
    })
  }

  // 4) 全局指令
  if (scanItems.some((i) => i.kind === 'instruction')) {
    const diskOk = hasExplicitDshHome && existsSync(join(dshHome, 'AGENTS.md'))
    const migrated = byTool.migrate_codex_instructions > 0 || diskOk
    items.push({
      kind: 'instruction',
      name: 'AGENTS.md / instructions.md',
      status: migrated ? 'migrated' : 'skipped',
      note: migrated ? `已就位（${join(dshHome, 'AGENTS.md')}）` : '未迁移：运行全局指令迁移',
    })
  }

  // 5) 记忆（含 dsh-mnemon 状态）
  if (scanItems.some((i) => i.kind === 'memory')) {
    const memOutExists = hasExplicitDshHome && existsSync(join(dshHome, 'memories', 'codex'))
    const mnemonExists = hasExplicitDshHome && existsSync(join(resolveMnemonRoot(), 'runtime', 'memories.json'))
    const migrated = byTool.migrate_codex_memory > 0 || memOutExists
    items.push({
      kind: 'memory',
      name: 'memories',
      status: migrated ? 'migrated' : 'skipped',
      note: migrated
        ? `已导出到 ${join(dshHome, 'memories', 'codex')}${mnemonExists ? '（dsh-mnemon 已就绪）' : ''}`
        : '未迁移：运行记忆迁移导出，并可按需导入 dsh-mnemon',
    })
  }

  // 6) 会话
  const sessionItem = scanItems.find((i) => i.kind === 'session')
  if (sessionItem) {
    const delegated = byTool.migrate_codex_sessions > 0
    const zstNote = sessionStats?.zstCount > 0 ? `；含 ${sessionStats.zstCount} 个 .jsonl.zst 压缩会话` : ''
    items.push({
      kind: 'session',
      name: 'sessions',
      status: delegated ? 'delegated' : 'skipped',
      note: delegated
        ? `已委托 dsh-chat-import 导入（台账 ${byTool.migrate_codex_sessions} 次）${zstNote}`
        : `会话导入由 dsh-chat-import 的 import_chat 承担${zstNote}`,
    })
  }

  // 7) 敏感资产（只报告存在）
  const secrets = scanItems.filter((i) => i.kind === 'secret')
  for (const s of secrets) {
    items.push({ kind: 'secret', name: s.name, status: 'skipped', note: s.note })
  }
  if (secrets.length) {
    warnings.push(`发现 ${secrets.length} 个凭据/状态文件（${secrets.map((s) => s.name).join(', ')}）：凭据绝不读取、不迁移`)
  }

  const pending = items.filter((i) => i.status === 'skipped' && i.kind !== 'secret' && i.kind !== 'session')
  if (pending.length) {
    warnings.push(`有 ${pending.length} 类资产尚未迁移（${pending.map((i) => i.name).join('、')}）`)
  }

  return makeReport({ items, warnings, ledgerPath: opts.ledgerDir })
}
