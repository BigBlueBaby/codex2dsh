// lib/settings.mjs —— 模型 / Provider / 权限 / 项目信任 → 只读建议（适配 DSH 0.3 settings.yaml）
//
// 核心升级（v1.0.0）：
//   1. 修复 conflict 未设置 ok: false 的问题；
//   2. 统一使用 resolveSettingsSuggestPath 解析默认输出路径；
//   3. 清理 undefined 键，避免 YAML 输出 `reasoningEffort: undefined`；
//   4. 生成对齐 DSH 0.3 `llm-pi-ai.providers` 的只读建议片段（密钥严格脱敏 + 引导写入 .credentials.yaml）；
//   5. 顺带提示 hooks.json 与 rules/default.rules 的兼容差异。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseCodexConfig } from './config.mjs'
import { appendLedger } from './ledger.mjs'
import { maskEnv, makeReport } from './report.mjs'
import { renderYaml } from './yaml.mjs'
import { resolveSettingsSuggestPath } from './paths.mjs'

/** 沙箱级别 → 权限预设建议映射（语义近似，标注差异） */
export function sandboxToPreset(sandbox) {
  const map = {
    elevated: { preset: 'danger-full-access', note: '源 [windows].sandbox=elevated 近似 DSH 全权限预设，请按需收敛' },
    restricted: { preset: 'workspace-write', note: '源 [windows].sandbox=restricted 建议使用受限预设，请按需选择' },
    'danger-full-access': { preset: 'danger-full-access', note: '源 sandbox_mode=danger-full-access 对应全权限预设，请按需收敛' },
    'workspace-write': { preset: 'workspace-write', note: '源 sandbox_mode=workspace-write 对应工作区写入预设' },
    'read-only': { preset: 'read-only', note: '源 sandbox_mode=read-only 对应只读预设' },
  }
  return map[sandbox] ?? { preset: null, note: `源沙箱级别 "${sandbox}" 无直接对应，请按需选择` }
}

/**
 * 构建配置迁移建议（只读；apply 时只写建议片段文件，绝不自动改写 settings.yaml）。
 * @param {string} codexHome
 * @param {object} [opts] { outPath?, apply?, force?, dshHome?, ledgerDir? }
 */
export async function buildConfigSuggestions(codexHome, opts = {}) {
  const configPath = join(codexHome, 'config.toml')
  if (!existsSync(configPath)) {
    return {
      report: makeReport({ ok: false, error: `未找到 ${configPath}`, warnings: [`未找到 ${configPath}`] }),
      suggestions: null,
      yamlText: null,
    }
  }
  const { config } = parseCodexConfig(readFileSync(configPath, 'utf8'))
  const items = []
  const warnings = []
  const suggestions = {}

  // 1) agent-default-model 建议
  if (config.model || config.modelProvider) {
    const suggested = {
      provider: config.modelProvider ?? '（未知，请在 DSH settings.yaml 中配置 provider）',
      model: config.model ?? '（未知）',
      ...(config.modelReasoningEffort ? { reasoningEffort: config.modelReasoningEffort } : {}),
    }
    suggestions.agentDefaultModel = {
      suggested,
      note: config.modelProvider && config.modelProviders[config.modelProvider]
        ? `源 provider base_url: ${config.modelProviders[config.modelProvider].base_url ?? '（未声明）'}；DSH 侧请先在 settings.yaml 配置同名 provider 后采用本建议`
        : '源 provider 未声明 base_url，请在 DSH 侧自行配置',
    }
    items.push({
      kind: 'config',
      name: 'agent-default-model',
      status: 'generated',
      note: `建议默认模型：${suggested.provider} / ${suggested.model}${suggested.reasoningEffort ? ` (reasoning=${suggested.reasoningEffort})` : ''}`,
    })
  }

  // 2) provider 建议（凭据严格脱敏）
  const dshProvidersYaml = {}
  for (const [name, p] of Object.entries(config.modelProviders ?? {})) {
    const maskedEnv = maskEnv({
      experimental_bearer_token: p.experimental_bearer_token ?? '',
      api_key: p.api_key ?? '',
    })
    const sensitive = Object.values(maskedEnv.env).filter((v) => v === '****')
    const envRefName = `CODEX2DSH_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
    suggestions[`provider:${name}`] = {
      name: p.name ?? name,
      baseUrl: p.base_url ?? '',
      ...(p.wire_api ? { wireApi: p.wire_api } : {}),
      ...(p.requires_openai_auth !== undefined ? { requiresOpenaiAuth: p.requires_openai_auth } : {}),
      ...(sensitive.length ? { maskedSecrets: sensitive.length } : {}),
      note: sensitive.length
        ? `含凭据字段已脱敏（****）：请在 ~/.dsh/.credentials.yaml 或环境变量 \${${envRefName}} 中配置`
        : '无明文凭据字段',
    }
    dshProvidersYaml[name] = {
      ...(p.base_url ? { baseUrl: p.base_url } : {}),
      ...(p.wire_api ? { api: p.wire_api === 'responses' ? 'openai-responses' : 'openai-completions' } : {}),
      ...(sensitive.length ? { apiKey: `\${${envRefName}}` } : {}),
    }
    items.push({
      kind: 'config',
      name: `model_providers.${name}`,
      status: 'generated',
      secretsMasked: sensitive.length,
      note: sensitive.length ? `base_url=${p.base_url ?? '?'}（凭据已脱敏，建议环境变量化）` : `base_url=${p.base_url ?? '?'}`,
    })
  }

  // 3) 权限建议
  const sandbox = config.windows?.sandbox || config.sandboxMode
  if (sandbox) {
    const perm = sandboxToPreset(sandbox)
    suggestions.permission = {
      suggestedPreset: perm.preset,
      ...(config.approvalPolicy ? { approvalPolicy: config.approvalPolicy } : {}),
      note: perm.note,
    }
    items.push({ kind: 'config', name: 'permission', status: 'generated', note: perm.note })
  }

  // 4) 项目信任建议
  const trustedProjects = Object.entries(config.projects ?? {}).filter(([, v]) => v.trustLevel)
  if (trustedProjects.length) {
    suggestions.projects = trustedProjects.map(([path, v]) => ({
      path,
      trustLevel: v.trustLevel,
      suggestion: '建议挂载项目级指令资产（AGENTS.md 若有）',
    }))
    items.push({
      kind: 'config',
      name: 'projects',
      status: 'generated',
      note: `${trustedProjects.length} 个受信项目 → 项目级指令挂载建议`,
    })
  }

  // 5) Codex 专属 hooks.json / rules/default.rules 兼容提示
  if (existsSync(join(codexHome, 'hooks.json'))) {
    items.push({
      kind: 'config',
      name: 'hooks.json',
      status: 'skipped',
      note: 'Codex PreToolUse 钩子语义与 DSH 插件事件不同，需按需人工转换（不自动迁移）',
    })
  }
  if (existsSync(join(codexHome, 'rules', 'default.rules'))) {
    items.push({
      kind: 'config',
      name: 'rules/default.rules',
      status: 'skipped',
      note: 'Codex prefix_rule 与 DSH 权限预设语义不同，请结合 permission 建议人工配置',
    })
  }

  // 建议片段 YAML（确定性内容，幂等比对稳定）
  const yamlLines = [
    ['# codex2dsh 配置迁移建议（人工审阅后按需合入 ~/.dsh/settings.yaml）', null],
    ['# 密钥请统一存放于 ~/.dsh/.credentials.yaml 或环境变量，切勿把明文 Key 写入配置文件', null],
  ]
  if (suggestions.agentDefaultModel) {
    yamlLines.push(['agent-default-model', suggestions.agentDefaultModel.suggested])
  }
  if (Object.keys(dshProvidersYaml).length > 0) {
    yamlLines.push(['llm-pi-ai', { providers: dshProvidersYaml }])
  }
  if (suggestions.permission && suggestions.permission.suggestedPreset) {
    yamlLines.push(['permission', { defaultPreset: suggestions.permission.suggestedPreset }])
  }
  const yamlText = Object.keys(suggestions).length ? renderYaml(yamlLines) : null

  // apply：写建议片段（绝不写 settings.yaml）
  let ok = true
  let error
  if (opts.apply && yamlText) {
    const target = opts.outPath || (opts.ledgerDir ? join(opts.ledgerDir, 'settings-suggest.yml') : resolveSettingsSuggestPath(undefined, opts.dshHome))
    const existing = existsSync(target) ? readFileSync(target, 'utf8') : null
    let decision = 'none'
    if (existing === yamlText) decision = 'skip'
    else if (existing !== null && opts.force !== true) decision = 'conflict'
    else {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, yamlText, 'utf8')
      decision = 'write'
      if (opts.ledgerDir) {
        appendLedger(opts.ledgerDir, { tool: 'migrate_codex_config', source: configPath, target, status: 'generated' })
      }
    }
    if (decision === 'conflict') {
      ok = false
      error = `目标文件已存在且内容不同（${target}）；请勾选覆盖（force: true）后重试`
      warnings.push(error)
    }
    items.push({
      kind: 'config',
      name: 'settings-suggest.yml',
      status: decision === 'write' ? 'migrated' : decision === 'conflict' ? 'invalid' : 'skipped',
      target: existsSync(target) ? target : undefined,
      note: decision === 'write'
        ? '建议片段已写入，请人工审阅后应用'
        : decision === 'skip'
          ? '目标内容相同，幂等跳过'
          : '目标已存在且内容不同（用 force:true 覆盖）',
    })
  }

  return {
    report: makeReport({
      ok,
      error,
      items,
      warnings,
      previewed: opts.apply !== true,
      yamlPreview: yamlText || undefined,
      ledgerPath: opts.ledgerDir,
    }),
    suggestions,
    yamlText,
  }
}
