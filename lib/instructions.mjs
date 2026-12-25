// lib/instructions.mjs —— 全局指令迁移（AGENTS.md / instructions.md → $DSH_HOME/AGENTS.md）
//
// 核心升级（v1.0.0）：
//   1. 修复 tildeRe 兼容 Windows 反斜杠（~\.codex\tools\...）与正斜杠；
//   2. 修复 planInstructionsMigration 忽略 opts.dshHome 的缺陷；
//   3. 过滤常见英文停用词，消除 `<word> MCP` 对普通英文句子（如 "use MCP"）的误报；
//   4. dshMcpServers 同时聚合 mcp-mirror.cordis.yml 与 profile local-bundles / cordis.patch.yml；
//   5. 预览返回适配后文本摘要，方便 Web 面板展示改写明细。

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCodexConfig } from './config.mjs'
import { appendLedger } from './ledger.mjs'
import { makeReport } from './report.mjs'
import { resolveCodexHome, resolveDshHome, resolveRealPathSafe } from './paths.mjs'
import { extractServerNamesFromYaml, readMirrorServerNames } from './mcp.mjs'

/** 来源注释块（HTML 注释，Markdown 渲染不可见，正文零改动） */
export function sourceBlock(file) {
  return `<!-- codex2dsh: 来源 ${file}（迁移自 Codex，正文未改动；删除本行即可脱离追踪） -->\n\n`
}

/** 目标文件名（DSH 用户全局指令，USER_GLOBAL_FILE 固定为 AGENTS.md） */
export const GLOBAL_INSTRUCTIONS_FILE = 'AGENTS.md'

// 普通英文停用词：避免把 "use MCP" / "local MCP" / "the MCP" 误判为未配置的 MCP 服务器名
const MCP_WORD_STOPWORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'our', 'their', 'its',
  'use', 'using', 'used', 'via', 'with', 'from', 'for', 'to', 'of', 'in', 'on', 'by', 'as', 'at',
  'is', 'are', 'be', 'or', 'and', 'not', 'no', 'if', 'when', 'all', 'any', 'each', 'every', 'other',
  'new', 'old', 'more', 'some', 'such', 'only', 'also', 'even', 'just',
  'local', 'remote', 'stdio', 'http', 'sse', 'custom', 'external', 'builtin', 'official', 'third-party',
  'enable', 'disable', 'add', 'run', 'call', 'check', 'prefer', 'configure', 'install', 'setup', 'load',
  'server', 'servers', 'client', 'clients', 'tool', 'tools', 'config', 'plugin', 'protocol', 'mirror', 'service',
  'codex', 'dsh', 'agent', 'ai', 'cli', 'web', 'api', 'json', 'yaml', 'toml',
])

/** 分析指令资产：返回 { files, projects } */
export function analyzeInstructions(codexHome) {
  const files = []
  for (const name of ['AGENTS.md', 'instructions.md']) {
    const p = join(codexHome, name)
    const exists = existsSync(p)
    files.push({
      name,
      exists,
      size: exists ? statSync(p).size : 0,
    })
  }
  const projects = []
  const configPath = join(codexHome, 'config.toml')
  if (existsSync(configPath)) {
    const { config } = parseCodexConfig(readFileSync(configPath, 'utf8'))
    for (const [path, info] of Object.entries(config.projects ?? {})) {
      const agents = join(path, 'AGENTS.md')
      projects.push({ path, trustLevel: info.trustLevel, hasAgents: existsSync(agents), agentsPath: agents })
    }
  }
  return { files, projects }
}

/** 组装全局指令目标内容：AGENTS.md + instructions.md（若存在）合并 */
export function buildGlobalInstructionsContent(codexHome) {
  const sections = []
  const sources = []
  for (const name of ['AGENTS.md', 'instructions.md']) {
    const p = join(codexHome, name)
    if (!existsSync(p)) continue
    sections.push(sourceBlock(p) + readFileSync(p, 'utf8'))
    sources.push(name)
  }
  return { content: sections.join('\n\n---\n\n'), sources }
}

/**
 * 适配 Codex 专属引用 → DSH（工具路径改写 + MCP 前缀归一与存在性校验）。
 */
export function adaptCodexReferences(text, opts = {}) {
  const codexHome = (opts.codexHome || resolveCodexHome()).replace(/[\\/]+$/, '')
  const realCodexHome = resolveRealPathSafe(codexHome)?.replace(/[\\/]+$/, '')
  const dshHome = opts.dshHome || resolveDshHome()
  const toolsTarget = join(dshHome, 'codex2dsh', 'tools').replace(/\\/g, '/')
  const servers = new Set(opts.mcpServers ?? [])
  const changes = []
  const warnings = []

  let adapted = String(text ?? '')

  // 1) 本地工具路径改写（同时匹配 codexHome 与 Junction 真实路径）
  const homeRoots = [codexHome]
  if (realCodexHome && realCodexHome !== codexHome) homeRoots.push(realCodexHome)

  for (const root of homeRoots) {
    let flex = ''
    for (const ch of String(root)) {
      if (ch === '\\' || ch === '/') flex += '[\\\\/]'
      else if ('.*+?^${}()|[]'.includes(ch)) flex += '\\' + ch
      else flex += ch
    }
    const absRe = new RegExp('(' + flex + ')([\\\\/]+)tools([\\\\/]+)([^\\s"\'`<>\\\\/]+)', 'gi')
    adapted = adapted.replace(absRe, (m, _base, _sep1, _sep2, toolName) => {
      const dst = toolsTarget + '/' + toolName
      const backslash = m.includes('\\')
      const finalDst = backslash ? dst.replace(/\//g, '\\') : dst
      changes.push({ from: m, to: finalDst, kind: 'tool-path' })
      return finalDst
    })
  }

  // ~/.codex/tools/<name>、~\.codex\tools\<name>、$HOME/.codex/tools/<name>、%USERPROFILE%\.codex\tools\<name>
  const tildeRe = /(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)([\\/]+)\.codex([\\/]+)tools([\\/]+)([^\s"'`<>\\/]+)/gi
  adapted = adapted.replace(tildeRe, (m, _s1, _s2, _s3, toolName) => {
    const dst = toolsTarget + '/' + toolName
    const backslash = m.includes('\\')
    const finalDst = backslash ? dst.replace(/\//g, '\\') : dst
    changes.push({ from: m, to: finalDst, kind: 'tool-path' })
    return finalDst
  })

  // 2) MCP 工具前缀引用：mcp__<server>__
  const seen = new Set()
  const mcpPrefixRe = /mcp__([A-Za-z0-9_-]+)__/g
  const prefixFixes = []
  let mm
  while ((mm = mcpPrefixRe.exec(adapted))) {
    const raw = mm[1]
    const name = raw.replace(/_/g, '-')
    if (servers.has(raw) || servers.has(name)) {
      if (raw !== name && servers.has(name) && !servers.has(raw)) prefixFixes.push({ raw, name })
      continue
    }
    if (!seen.has('prefix:' + name)) {
      seen.add('prefix:' + name)
      warnings.push(`MCP 服务器 "${name}" 未在 DSH 配置中（mcp__${raw}__ 工具引用将失效）：请先在 DSH 配置该服务器，或从规则中移除相关引用`)
    }
  }
  for (const f of prefixFixes) {
    const from = 'mcp__' + f.raw + '__'
    const to = 'mcp__' + f.name + '__'
    if (adapted.includes(from)) {
      adapted = adapted.split(from).join(to)
      changes.push({ from, to, kind: 'mcp-prefix' })
    }
  }

  // 3) 「<server> MCP」字样引用检查（排除普通英文停用词）
  const mcpWordRe = /([A-Za-z][A-Za-z0-9_-]*)[`"']?\s+MCP\b/g
  const serverKeys = new Set([...servers].map((s) => s.toLowerCase()))
  // 同时把下划线/连字符归一化形态加入集合，减少误报
  for (const s of servers) {
    serverKeys.add(s.toLowerCase().replace(/_/g, '-'))
    serverKeys.add(s.toLowerCase().replace(/-/g, '_'))
  }
  while ((mm = mcpWordRe.exec(adapted))) {
    const name = mm[1]
    const key = name.toLowerCase()
    if (
      name.startsWith('mcp__') ||
      MCP_WORD_STOPWORDS.has(key) ||
      serverKeys.has(key) ||
      seen.has('word:' + key)
    ) {
      continue
    }
    seen.add('word:' + key)
    warnings.push(`规则引用 MCP 服务器 "${name}" 未在 DSH 配置中（将失效）：请先在 DSH 配置该服务器，或从规则中移除相关引用`)
  }

  return { adapted, changes, warnings }
}

/** 读取 DSH 侧全部已配置 MCP 服务器名（聚合 mirror + 各 profile 的 cordis.patch.yml 与 local-bundles） */
export function dshMcpServers(dshHome) {
  const names = new Set(readMirrorServerNames(join(dshHome, 'codex2dsh', 'mcp-mirror.cordis.yml')))
  const profilesRoot = join(dshHome, 'profiles')
  if (existsSync(profilesRoot)) {
    try {
      for (const p of readdirSync(profilesRoot, { withFileTypes: true })) {
        if (!p.isDirectory()) continue
        const pDir = join(profilesRoot, p.name)
        const patchFile = join(pDir, 'cordis.patch.yml')
        if (existsSync(patchFile)) {
          try {
            for (const n of extractServerNamesFromYaml(readFileSync(patchFile, 'utf8'))) names.add(n)
          } catch { /* ignore */ }
        }
        const lbRoot = join(pDir, 'local-bundles')
        if (existsSync(lbRoot)) {
          try {
            for (const lb of readdirSync(lbRoot, { withFileTypes: true })) {
              if (!lb.isDirectory()) continue
              const lbPatch = join(lbRoot, lb.name, 'cordis.patch.yml')
              if (existsSync(lbPatch)) {
                for (const n of extractServerNamesFromYaml(readFileSync(lbPatch, 'utf8'))) names.add(n)
              }
            }
          } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
  }
  return [...names]
}

/** 预览指令迁移（dry-run，零副作用） */
export async function planInstructionsMigration(codexHome, opts = {}) {
  const { files, projects } = analyzeInstructions(codexHome)
  const dshHome = opts.dshHome || resolveDshHome()
  const target = opts.dshHome ? join(dshHome, GLOBAL_INSTRUCTIONS_FILE) : join('$DSH_HOME', GLOBAL_INSTRUCTIONS_FILE)
  const items = []
  const warnings = []
  let textPreview
  const present = files.filter((f) => f.exists)
  if (present.length === 0) {
    items.push({ kind: 'instruction', name: 'AGENTS.md', status: 'skipped', note: '源文件不存在（AGENTS.md / instructions.md）' })
  } else {
    const mcpServers = opts.mcpServers ?? dshMcpServers(dshHome)
    const built = buildGlobalInstructionsContent(codexHome)
    const adapt = adaptCodexReferences(built.content, { codexHome, dshHome, mcpServers })
    warnings.push(...adapt.warnings)
    textPreview = adapt.adapted.slice(0, 6000)
    for (const f of present) {
      items.push({
        kind: 'instruction',
        name: f.name,
        status: 'previewed',
        target,
        note: `${f.size} bytes → 合并落盘 ${target}；适配预览：${adapt.changes.length} 处 Codex 引用将改写，MCP 引用已对照 ${mcpServers.length} 个服务器校验`,
      })
    }
  }
  for (const p of projects) {
    if (p.hasAgents) {
      items.push({
        kind: 'instruction',
        name: join(p.path, 'AGENTS.md'),
        status: 'previewed',
        note: `项目级规则（trust=${p.trustLevel}）：建议在 DSH 项目级指令资产挂载，不自动写盘`,
      })
    }
  }
  return makeReport({ items, previewed: true, warnings, textPreview })
}

/** 执行指令迁移（apply 语义） */
export async function migrateInstructions(codexHome, dshHome, opts = {}) {
  const ledgerDir = opts.ledgerDir
  const { files, projects } = analyzeInstructions(codexHome)
  const items = []
  const warnings = []
  const target = join(dshHome, GLOBAL_INSTRUCTIONS_FILE)
  let textPreview

  const { content, sources } = buildGlobalInstructionsContent(codexHome)
  const presentFiles = files.filter((f) => f.exists)
  if (sources.length === 0) {
    for (const f of presentFiles.length ? presentFiles : [{ name: 'AGENTS.md' }]) {
      items.push({ kind: 'instruction', name: f.name, status: 'skipped', note: '源文件不存在' })
    }
  } else {
    const mcpServers = opts.mcpServers ?? dshMcpServers(dshHome)
    const adapt = adaptCodexReferences(content, { codexHome, dshHome, mcpServers })
    warnings.push(...adapt.warnings)
    textPreview = adapt.adapted.slice(0, 6000)
    const note = adapt.changes.length > 0
      ? `已针对 DSH 适配改写 ${adapt.changes.length} 处 Codex 引用（工具路径→$DSH_HOME/codex2dsh/tools/；MCP 引用已校验）`
      : `MCP 引用已校验（${mcpServers.length} 个服务器）`
    const existing = existsSync(target) ? readFileSync(target, 'utf8') : null
    if (existing === adapt.adapted) {
      for (const name of sources) {
        items.push({ kind: 'instruction', name, status: 'skipped', target, note: '目标内容相同，幂等跳过' })
      }
    } else if (existing !== null && opts.force !== true) {
      for (const name of sources) {
        items.push({ kind: 'instruction', name, status: 'skipped', target, note: `目标已存在且内容不同（${target}）；请勾选 force 覆盖` })
      }
    } else {
      mkdirSync(dshHome, { recursive: true })
      writeFileSync(target, adapt.adapted, 'utf8')
      for (const name of sources) {
        if (ledgerDir) {
          appendLedger(ledgerDir, { tool: 'migrate_codex_instructions', source: join(codexHome, name), target, status: 'migrated' })
        }
        items.push({ kind: 'instruction', name, status: 'migrated', target, note })
      }
    }
  }

  for (const p of projects) {
    if (p.hasAgents) {
      items.push({
        kind: 'instruction',
        name: join(p.path, 'AGENTS.md'),
        status: 'skipped',
        note: `项目级规则（trust=${p.trustLevel}）已探测：建议在 DSH 项目级指令资产手动挂载，本工具不自动写盘`,
      })
    }
  }

  return makeReport({ items, warnings, textPreview, ledgerPath: ledgerDir })
}
