// lib/tools.mjs —— DSH Agent 工具面注册（全部 14 个工具，与 index.d.ts 同步）

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { installMcpLocalBundle, runMcpMigration } from './mcp.mjs'
import { planSkillsMigration, migrateSkills } from './skills.mjs'
import { planInstructionsMigration, migrateInstructions } from './instructions.mjs'
import { planMemoryMigration, migrateMemory, importMemoryToMnemon } from './memory.mjs'
import { buildConfigSuggestions } from './settings.mjs'
import { runDoctor } from './doctor.mjs'
import { planSessionsMigration } from './delegate.mjs'
import { planTitleBackfill } from './title.mjs'
import { verifyMigration } from './verify.mjs'
import { planRegroup } from './regroup.mjs'
import { makeReport } from './report.mjs'
import { readLedgerSafe } from './ledger.mjs'
import { scanCodexHome } from './scan.mjs'
import {
  resolveCodexHome,
  resolveAgentsHome,
  resolveDshHome,
  resolveDshSkillsDir,
  resolveMcpMirrorPath,
} from './paths.mjs'

/** 统一 output 声明：规范 JSON 值 + 文本渲染 */
function toolOutput() {
  return {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  }
}

/**
 * 注册全部工具。
 * @param {object} ctx host 上下文（tools 已注入）
 * @param {string} ledgerDir 台账目录
 */
export function registerTools(ctx, ledgerDir) {
  // 1) migrate_codex_preview
  ctx.tools.register(defineTool({
    name: 'migrate_codex_preview',
    description: '只读扫描 ~/.codex 全部可迁移资产（MCP/技能/指令/记忆/会话含 .jsonl.zst/敏感文件），返回结构化清单与规模；零副作用。',
    parameters: {
      codexHome: { type: 'string', description: '可选：Codex 配置根（默认 ~/.codex，可用环境变量 CODEX_HOME 覆盖）' },
    },
    output: toolOutput(),
    async execute(args) {
      const codexHome = resolveCodexHome(args?.codexHome)
      const { items, warnings, sessionStats, realPath } = scanCodexHome(codexHome)
      const report = makeReport({ items, warnings, previewed: true, ledgerPath: ledgerDir })
      report.sessionStats = sessionStats
      if (realPath && realPath !== codexHome) report.realPath = realPath
      return report
    },
  }))

  // 2) migrate_codex_mcp
  ctx.tools.register(defineTool({
    name: 'migrate_codex_mcp',
    description: '把 Codex config.toml 的 [mcp_servers.*]（含 stdio 与 streamable-http/url/bearer_token_env_var/多行 args）镜像为 DSH MCP client 配置片段（mcp-mirror.cordis.yml）；默认 dry-run，apply:true 才写盘；可选 installBundle:true 同步安装为 DSH 0.3 独立 local-bundle（防设置页覆写）。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时写盘生成 mcp-mirror.cordis.yml；缺省 false = 预览' },
      codexHome: { type: 'string', description: '可选：Codex 配置根（默认 ~/.codex）' },
      dshHome: { type: 'string', description: '可选：DSH 数据根（默认 ~/.dsh）' },
      outPath: { type: 'string', description: '可选：镜像文件输出路径（默认 $DSH_HOME/codex2dsh/mcp-mirror.cordis.yml）' },
      excludeRuntime: { type: 'boolean', description: '可选：排除 Codex 运行时服务器（默认 true）' },
      excludeDisabled: { type: 'boolean', description: '可选：排除 enabled=false 的已禁用服务器（默认 true）' },
      force: { type: 'boolean', description: '可选：目标已存在且内容不同时强制覆盖（默认 false）' },
      expectedHash: { type: 'string', description: '可选：源文件期望 SHA-256（小写 hex），不匹配则失败' },
      maskSecrets: { type: 'boolean', description: '可选：true 时密钥脱敏为 ****（默认 false = 按原样迁移，仅报告计数）' },
      include: { type: 'array', items: { type: 'string' }, description: '可选：只迁移这些服务器（精确名；空数组 [] = 不选任何项）' },
      exclude: { type: 'array', items: { type: 'string' }, description: '可选：排除这些服务器（支持 * 前缀通配，如 "node_*"）' },
      migrateTools: { type: 'boolean', description: '可选：迁移本地工具目录（如 mcp-toolbox）并重写镜像路径（默认 true）' },
      toolsTarget: { type: 'string', description: '可选：工具迁移目标根（默认 $DSH_HOME/codex2dsh/tools）' },
      installBundle: { type: 'boolean', description: '可选：apply 时同步安装为独立 local-bundle 到指定 profile（默认 false）' },
      profile: { type: 'string', description: '可选：配合 installBundle 使用的目标 DSH profile 名（如 desktop）' },
      bundleName: { type: 'string', description: '可选：local-bundle 名称（默认 codex2dsh-mcp）' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      return runMcpMigration({
        codexHome: a.codexHome,
        dshHome: a.dshHome,
        outPath: a.outPath,
        excludeRuntime: a.excludeRuntime !== false,
        excludeDisabled: a.excludeDisabled !== false,
        force: a.force === true,
        expectedHash: a.expectedHash,
        apply: a.apply === true,
        maskSecrets: a.maskSecrets === true,
        include: a.include,
        exclude: a.exclude,
        migrateTools: a.migrateTools !== false,
        toolsTarget: a.toolsTarget,
        installBundle: a.installBundle === true,
        profile: a.profile,
        bundleName: a.bundleName,
      }, { ledgerDir })
    },
  }))

  // 3) codex2dsh_install_mcp_bundle
  ctx.tools.register(defineTool({
    name: 'codex2dsh_install_mcp_bundle',
    description: '把已生成的 mcp-mirror.cordis.yml 安装为 DSH 0.3 独立 local-bundle（profiles/<profile>/local-bundles/<bundleName>）并登记到 profile package.json（自动备份），避免设置页保存覆写 cordis.patch.yml；默认 dry-run。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时落盘并更新 profile package.json；缺省 false = 预览' },
      profile: { type: 'string', description: '目标 DSH profile 名称（默认 desktop）' },
      bundleName: { type: 'string', description: 'local-bundle 目录与包名（默认 codex2dsh-mcp）' },
      mirrorPath: { type: 'string', description: '可选：指定镜像 YAML 路径（默认 $DSH_HOME/codex2dsh/mcp-mirror.cordis.yml）' },
      dshHome: { type: 'string', description: '可选：DSH 家目录（默认 ~/.dsh）' },
      force: { type: 'boolean', description: '可选：覆盖已有 bundle 内容（默认 true）' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const dshHome = resolveDshHome(a.dshHome)
      const mirrorPath = resolveMcpMirrorPath(a.mirrorPath, dshHome)
      if (!existsSync(mirrorPath)) {
        return makeReport({ ok: false, error: `未找到 MCP 镜像文件：${mirrorPath}`, warnings: ['请先运行 migrate_codex_mcp(apply: true) 生成镜像片段'] })
      }
      const { readFileSync } = await import('node:fs')
      return installMcpLocalBundle({
        dshHome,
        profile: a.profile || 'desktop',
        bundleName: a.bundleName || 'codex2dsh-mcp',
        mirrorContent: readFileSync(mirrorPath, 'utf8'),
        dryRun: a.apply !== true,
        force: a.force !== false,
        ledgerDir,
      })
    },
  }))

  // 4) migrate_codex_skills
  ctx.tools.register(defineTool({
    name: 'migrate_codex_skills',
    description: '把 ~/.codex/skills 的用户技能转换落盘为 DSH 技能资产（支持 ~/.dsh/skills 专属优先目录或 ~/.agents/skills 跨代理目录）；完整复制 scripts/references/assets 等全部附属文件；默认 dry-run。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时落盘；缺省 false = 预览' },
      codexHome: { type: 'string' },
      agentsHome: { type: 'string', description: '可选：跨代理技能落盘根（<agentsHome>/skills，默认 ~/.agents）' },
      skillsTarget: { type: 'string', enum: ['dsh', 'agents'], description: '可选：落盘目标（dsh = ~/.dsh/skills 优先；agents = ~/.agents/skills 共享）' },
      dshHome: { type: 'string', description: '可选：配合 skillsTarget="dsh" 使用的 DSH 数据根' },
      fixFrontmatter: { type: 'boolean', description: '可选：缺 frontmatter 时用目录名/首段自动补全' },
      force: { type: 'boolean', description: '可选：目标同名且内容不同时覆盖（默认 false，自动幂等消歧为 <name>-codex）' },
      include: { type: 'array', items: { type: 'string' }, description: '可选：只迁移这些技能（空数组 [] = 不选任何项）' },
      exclude: { type: 'array', items: { type: 'string' }, description: '可选：排除这些技能（支持 * 前缀通配，如 "ccpanes-*"）' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      const skillsDir = join(codexHome, 'skills')
      if (!existsSync(skillsDir)) {
        return makeReport({ ok: false, error: `未找到技能目录 ${skillsDir}`, warnings: [`未找到技能目录 ${skillsDir}`] })
      }
      const skillsTargetDir = a.skillsTarget === 'dsh' ? resolveDshSkillsDir(a.dshHome) : undefined
      const agentsHome = resolveAgentsHome(a.agentsHome)
      const opts = {
        agentsHome,
        skillsTargetDir,
        fixFrontmatter: a.fixFrontmatter === true,
        force: a.force === true,
        ledgerDir,
        include: a.include,
        exclude: a.exclude,
      }
      if (!a.apply) {
        return planSkillsMigration(skillsDir, opts)
      }
      return migrateSkills(skillsDir, agentsHome, opts)
    },
  }))

  // 5) migrate_codex_instructions
  ctx.tools.register(defineTool({
    name: 'migrate_codex_instructions',
    description: '把 ~/.codex/AGENTS.md 与 instructions.md 迁移为 DSH 用户全局指令（$DSH_HOME/AGENTS.md），自动改写工具路径并校验 MCP 引用；默认 dry-run。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时落盘；缺省 false = 预览' },
      codexHome: { type: 'string' },
      dshHome: { type: 'string', description: '可选：DSH 家目录（默认 ~/.dsh），指令写到 <dshHome>/AGENTS.md' },
      force: { type: 'boolean', description: '可选：目标已存在且内容不同时覆盖' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      const dshHome = resolveDshHome(a.dshHome)
      if (!a.apply) return planInstructionsMigration(codexHome, { dshHome })
      return migrateInstructions(codexHome, dshHome, { force: a.force === true, ledgerDir })
    },
  }))

  // 6) migrate_codex_memory
  ctx.tools.register(defineTool({
    name: 'migrate_codex_memory',
    description: '把 Codex 记忆（memories/、memories_v2/ 与 memories*_1.sqlite 只读探测）导出为 DSH 记忆资产；默认 dry-run。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时落盘；缺省 false = 预览' },
      codexHome: { type: 'string' },
      outDir: { type: 'string', description: '可选：记忆资产输出目录（默认 $DSH_HOME/memories/codex）' },
      force: { type: 'boolean', description: '可选：目标已存在且内容不同时覆盖' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      const outDir = a.outDir || join(resolveDshHome(), 'memories', 'codex')
      if (!a.apply) return planMemoryMigration(codexHome, {})
      return migrateMemory(codexHome, outDir, { force: a.force === true, ledgerDir })
    },
  }))

  // 7) migrate_codex_config
  ctx.tools.register(defineTool({
    name: 'migrate_codex_config',
    description: '只读生成模型/Provider（DSH 0.3 llm-pi-ai）/权限/项目信任迁移建议（settings-suggest.yml），绝不自动修改 settings.yaml。',
    parameters: {
      codexHome: { type: 'string' },
      apply: { type: 'boolean', description: 'true 时写建议片段文件；缺省 false = 只返回结构化建议' },
      outPath: { type: 'string', description: '可选：建议片段输出路径' },
      force: { type: 'boolean' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      const { report, suggestions, yamlText } = await buildConfigSuggestions(codexHome, {
        apply: a.apply === true,
        outPath: a.outPath,
        force: a.force === true,
        ledgerDir,
      })
      return { ...report, ...(suggestions ? { suggestions } : {}), ...(yamlText && !a.apply ? { yamlPreview: yamlText } : {}) }
    },
  }))

  // 8) migrate_codex_sessions
  ctx.tools.register(defineTool({
    name: 'migrate_codex_sessions',
    description: '统计 ~/.codex/sessions 会话规模（含 .jsonl 与 .jsonl.zst）并委托 import_chat（dsh-chat-import）导入为可续聊的 DSH 会话；可选 stageZst:true 自动暂存解压 .jsonl.zst。',
    parameters: {
      preview: { type: 'boolean', description: 'true 时只统计与委托预览（不落盘）' },
      codexHome: { type: 'string' },
      budget: { type: 'integer', description: '可选：上下文预算（token 数），透传给 import_chat' },
      restamp: { type: 'boolean', description: '可选：导入会话时间戳平移到当前时间，透传给 import_chat' },
      stageZst: { type: 'boolean', description: '可选：自动将 .jsonl.zst 增量解压到只读暂存目录后导入' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      return planSessionsMigration(codexHome, ctx, {
        preview: a.preview === true,
        budget: a.budget,
        restamp: a.restamp === true,
        stageZst: a.stageZst === true,
        ledgerDir,
      })
    },
  }))

  // 9) codex2dsh_fix_titles
  ctx.tools.register(defineTool({
    name: 'codex2dsh_fix_titles',
    description: '修复已导入 Codex 会话的标题：从 session_index.jsonl 或 rollout（支持 .jsonl 与 .jsonl.zst）回填 session/title 事件；只补不覆盖；默认 dry-run。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时写盘追加 session/title 事件；缺省 false = 只预览' },
      codexHome: { type: 'string' },
      sessionIds: { type: 'array', items: { type: 'string' }, description: '可选：只处理这些 DSH 会话 id' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      return planTitleBackfill(ctx, {
        codexHome,
        sessionIds: Array.isArray(a.sessionIds) ? a.sessionIds : null,
        dryRun: a.apply !== true,
        ledgerDir,
      })
    },
  }))

  // 10) codex2dsh_regroup_sessions
  ctx.tools.register(defineTool({
    name: 'codex2dsh_regroup_sessions',
    description: '整理已导入 Codex 会话的工作区：把非工作区会话统一归到单个 DSH 工作区（原子改写 header.cwd + 安全移动目录）；默认 dry-run；执行后需重启 DSH。',
    parameters: {
      apply: { type: 'boolean', description: 'true 时执行归组；缺省 false = 只预览' },
      codexHome: { type: 'string' },
      regroupDir: { type: 'string', description: '可选：非工作区会话统一目录' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      const codexHome = resolveCodexHome(a.codexHome)
      return planRegroup(ctx, {
        codexHome,
        regroupDir: typeof a.regroupDir === 'string' && a.regroupDir ? a.regroupDir : undefined,
        dryRun: a.apply !== true,
        ledgerDir,
      })
    },
  }))

  // 11) codex2dsh_import_memory
  ctx.tools.register(defineTool({
    name: 'codex2dsh_import_memory',
    description: '把迁移的 Codex 记忆导入 dsh-mnemon（全局记忆引擎，~/.mnemon）：Runtime 层提炼条目（容量裁剪去重）+ Documents 层导入完整文档；支持 dryRun 预览。',
    parameters: {
      codexHome: { type: 'string' },
      mnemonRoot: { type: 'string', description: '可选：dsh-mnemon 存储根（默认 ~/.mnemon）' },
      dryRun: { type: 'boolean', description: '可选：true 时只预览不写入' },
      force: { type: 'boolean', description: '可选：true 时覆盖已导入的同名文档' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      return importMemoryToMnemon({
        codexHome: resolveCodexHome(a.codexHome),
        mnemonRoot: a.mnemonRoot,
        dryRun: a.dryRun === true,
        force: a.force === true,
        ledgerDir,
      })
    },
  }))

  // 12) codex2dsh_verify
  ctx.tools.register(defineTool({
    name: 'codex2dsh_verify',
    description: '迁移可调用性验证（只读）：检查 MCP 是否已通过 local-bundle 或 cordis.patch.yml 挂载、插件重复加载、stdio 命令可执行、AGENTS.md 引用是否成立。',
    parameters: {
      codexHome: { type: 'string' },
      dshHome: { type: 'string', description: '可选：DSH 家目录（默认 $DSH_HOME）' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      return verifyMigration(resolveCodexHome(a.codexHome), resolveDshHome(a.dshHome), { ledgerDir })
    },
  }))

  // 13) codex2dsh_doctor
  ctx.tools.register(defineTool({
    name: 'codex2dsh_doctor',
    description: '迁移体检：逐资产状态（已迁移/待迁移/不可迁移/密钥残留）与汇总。',
    parameters: {
      codexHome: { type: 'string' },
      dshHome: { type: 'string' },
    },
    output: toolOutput(),
    async execute(args) {
      const a = args ?? {}
      return runDoctor(resolveCodexHome(a.codexHome), {
        ledgerDir,
        dshHome: resolveDshHome(a.dshHome),
      })
    },
  }))

  // 14) codex2dsh_ledger
  ctx.tools.register(defineTool({
    name: 'codex2dsh_ledger',
    description: '打印迁移台账摘要（容错读取）。',
    parameters: {},
    output: toolOutput(),
    async execute() {
      const { entries, corrupted, error } = readLedgerSafe(ledgerDir)
      return {
        ok: !corrupted,
        entries: entries.slice(-30),
        total: entries.length,
        ledgerPath: join(ledgerDir, 'ledger.json'),
        ...(corrupted ? { error: `台账损坏：${error}` } : {}),
      }
    },
  }))
}
