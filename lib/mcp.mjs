// lib/mcp.mjs —— MCP 镜像计划、YAML 渲染与 DSH 0.3 Local Bundle 安装
//
// 核心升级（v1.0.0）：
//   1. 完整支持 stdio 与 streamable-http（url / http_headers / env_http_headers /
//      bearer_token_env_var → !!js 动态表达式 / http_headers_helper 提示）；
//   2. 自动跳过 enabled = false 的已禁用服务器；修复 include: [] 空数组误全选缺陷；
//   3. 严格对齐 @deepseek-ai/dsh-mcp-client Schema（serverName 长度与字符集校验、
//      cwd、toolCallTimeoutMs、failOnStartupError: false）；
//   4. detectLocalTools / rewriteToolPaths 兼容 Linux 大小写敏感与 Windows Junction；
//   5. 新增 installMcpLocalBundle：把 MCP 写入 profiles/<p>/local-bundles/codex2dsh-mcp，
//      彻底避免 DSH 0.3 设置页保存时覆写用户 cordis.patch.yml 导致 MCP 丢失。

import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { renderScalar, jsExpr } from './yaml.mjs'
import { maskArgs, maskEnv, makeReport, sha256 } from './report.mjs'
import { parseCodexConfig } from './config.mjs'
import { appendLedger } from './ledger.mjs'
import {
  resolveCodexHome,
  resolveDshHome,
  resolveMcpMirrorPath,
  resolveCodex2dshHome,
  resolveRealPathSafe,
} from './paths.mjs'

// 运行时服务器名称特征（Codex 自带能力，DSH 有等价物，默认排除）
const RUNTIME_NAME_RE = /^(node_repl|computer_use|browser|chrome)([._-]|$)/
// 运行时命令路径特征
const RUNTIME_PATH_RE = /[\\/]Codex[\\/]runtimes[\\/]|[\\/]openai-bundled[\\/]|codex-computer-use|node_repl\.exe/i
// env 特征：CODEX_CLI_PATH / SKY_CUA_* 说明服务器由 Codex 运行时托管
const RUNTIME_ENV_RE = /^(CODEX_CLI_PATH|SKY_CUA_|NODE_REPL_)/
// DSH dsh-mcp-client serverName 合法正则（1~32 字符）
export const DSH_SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/

/** 规范化 serverName 到 dsh-mcp-client 约束（[A-Za-z0-9_-]{1,32}） */
export function sanitizeServerName(raw) {
  const s = String(raw ?? '').trim()
  if (DSH_SERVER_NAME_RE.test(s)) return { name: s, changed: false }
  const cleaned = s.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'mcp-server'
  return { name: cleaned, changed: true }
}

/**
 * 判定服务器是否为 Codex 运行时自带（应默认排除）。
 * @param {{ name: string, command: string, env: Record<string,string> }} server
 */
export function isRuntimeServer(server) {
  if (RUNTIME_NAME_RE.test(server.name ?? '')) return true
  if (RUNTIME_PATH_RE.test(server.command ?? '')) return true
  return Object.keys(server.env ?? {}).some((k) => RUNTIME_ENV_RE.test(k))
}

/** 判断 MCP 服务器是否使用 HTTP 传输 */
export function isHttpServer(server) {
  const t = String(server?.type ?? '').toLowerCase()
  return t === 'http' || t === 'streamable-http' || t === 'sse' || Boolean(server?.url)
}

/**
 * 构建 MCP 迁移计划：源服务器 → 目标条目（支持选择性过滤与密钥策略）。
 * 注意：opts.include 传空数组 [] 表示「显式不选任何项」，不再等同于全选！
 * @param {object} parsedConfig parseCodexConfig 的 config
 * @param {object} [opts]
 * @returns {{ plan: Array, excluded: Array, excludedReasons: Record<string,string>, maskedCount: number }}
 */
export function buildMcpPlan(parsedConfig, opts = {}) {
  const excludeRuntime = opts.excludeRuntime !== false
  const excludeDisabled = opts.excludeDisabled !== false
  const maskSecrets = opts.maskSecrets === true
  const include = Array.isArray(opts.include) ? new Set(opts.include) : null
  const exclude = Array.isArray(opts.exclude) && opts.exclude.length ? opts.exclude : null
  const plan = []
  const excluded = []
  const excludedReasons = {}
  let maskedCount = 0

  const isExcludedByFilter = (name) => {
    if (include !== null && !include.has(name)) return true
    if (exclude && exclude.some((e) => e === name || (e.endsWith('*') && name.startsWith(e.slice(0, -1))))) return true
    return false
  }

  for (const [rawName, server] of Object.entries(parsedConfig.mcpServers ?? {})) {
    if (excludeRuntime && isRuntimeServer({ name: rawName, command: server.command, env: server.env })) {
      excluded.push(rawName)
      excludedReasons[rawName] = 'runtime'
      continue
    }
    if (excludeDisabled && server.enabled === false) {
      excluded.push(rawName)
      excludedReasons[rawName] = 'disabled'
      continue
    }
    if (isExcludedByFilter(rawName)) {
      excluded.push(rawName)
      excludedReasons[rawName] = 'filtered'
      continue
    }

    const { name, changed: nameSanitized } = sanitizeServerName(rawName)
    const maskedArgs = maskArgs(server.args ?? [], { mask: maskSecrets })
    const maskedEnv = maskEnv(server.env ?? {}, { mask: maskSecrets })
    const maskedHeaders = server.httpHeaders ? maskEnv(server.httpHeaders, { mask: maskSecrets }) : { env: {}, maskedCount: 0 }
    const totalMasked = maskedArgs.maskedCount + maskedEnv.maskedCount + maskedHeaders.maskedCount
    maskedCount += totalMasked

    const http = isHttpServer(server)
    const entry = {
      name,
      ...(nameSanitized ? { originalName: rawName } : {}),
      type: http ? 'http' : (server.type ?? 'stdio'),
      transport: http ? 'streamable-http' : 'stdio',
      enabled: server.enabled !== false,
      command: server.command ?? '',
      args: maskedArgs.args.map((v) => String(v)),
      env: maskedEnv.env,
      envVars: Array.isArray(server.envVars) && server.envVars.length ? [...server.envVars] : undefined,
      cwd: server.cwd || undefined,
      url: server.url || undefined,
      bearerTokenEnvVar: server.bearerTokenEnvVar || undefined,
      httpHeaders: Object.keys(maskedHeaders.env).length ? maskedHeaders.env : undefined,
      envHttpHeaders: server.envHttpHeaders && Object.keys(server.envHttpHeaders).length ? { ...server.envHttpHeaders } : undefined,
      httpHeadersHelper: server.httpHeadersHelper || undefined,
      startupTimeoutSec: server.startupTimeoutSec ?? undefined,
      toolTimeoutSec: server.toolTimeoutSec ?? undefined,
      secretsMasked: totalMasked,
      partial: server._partial ? [...server._partial] : [],
    }
    if (Object.keys(entry.env).length === 0) delete entry.env
    if (entry.envVars === undefined) delete entry.envVars
    if (entry.cwd === undefined) delete entry.cwd
    if (entry.url === undefined) delete entry.url
    if (entry.bearerTokenEnvVar === undefined) delete entry.bearerTokenEnvVar
    if (entry.httpHeaders === undefined) delete entry.httpHeaders
    if (entry.envHttpHeaders === undefined) delete entry.envHttpHeaders
    if (entry.httpHeadersHelper === undefined) delete entry.httpHeadersHelper
    if (entry.startupTimeoutSec === undefined) delete entry.startupTimeoutSec
    if (entry.toolTimeoutSec === undefined) delete entry.toolTimeoutSec
    if (entry.secretsMasked === 0) delete entry.secretsMasked
    if (entry.partial.length === 0) delete entry.partial
    plan.push(entry)
  }

  return { plan, excluded, excludedReasons, maskedCount }
}

/** 构造 codexHome/tools 的规范前缀列表（包含软链/Junction 真实路径，支持大小写保留切片） */
function buildToolsMarkers(codexHome) {
  const roots = new Set([join(codexHome, 'tools')])
  const realHome = resolveRealPathSafe(codexHome)
  if (realHome && realHome !== codexHome) roots.add(join(realHome, 'tools'))
  return [...roots].map((root) => ({
    root,
    norm: root.replace(/\\/g, '/').replace(/\/+$/, '') + '/',
  }))
}

/**
 * 检测计划中引用的本地工具目录（~/.codex/tools/<name> 及 Junction 真实路径）。
 * 保留原始目录名大小写（修复 Linux/macOS 大小写敏感文件系统找不到目录的问题）。
 */
export function detectLocalTools(codexHome, plan) {
  const markers = buildToolsMarkers(codexHome)
  const caseInsensitive = process.platform === 'win32'
  const found = new Map()

  const probe = (value) => {
    if (typeof value !== 'string' || !value) return
    const normOrig = value.replace(/\\/g, '/')
    const normCmp = caseInsensitive ? normOrig.toLowerCase() : normOrig
    for (const m of markers) {
      const mCmp = caseInsensitive ? m.norm.toLowerCase() : m.norm
      const idx = normCmp.indexOf(mCmp)
      if (idx < 0) continue
      // 从保留原始大小写的 normOrig 切出目录名
      const rest = normOrig.slice(idx + m.norm.length)
      const name = rest.split('/')[0]
      if (name && !found.has(name.toLowerCase())) {
        found.set(name.toLowerCase(), { name, root: m.root })
      }
    }
  }

  for (const s of plan) {
    probe(s.command)
    for (const a of s.args ?? []) probe(a)
    for (const v of Object.values(s.env ?? {})) probe(v)
    if (s.cwd) probe(s.cwd)
  }

  const out = []
  for (const { name, root } of found.values()) {
    const dir = join(root, name)
    if (existsSync(dir)) {
      out.push({ name, dir, size: dirSize(dir) })
    }
  }
  return out
}

/** 递归统计目录体积（字节） */
function dirSize(dir) {
  let total = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    try {
      if (e.isDirectory()) total += dirSize(p)
      else if (e.isFile()) total += statSync(p).size
    } catch { /* 跳过不可读项 */ }
  }
  return total
}

/** 转义正则特殊字符 */
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 重写计划中的 Codex 路径为 DSH 侧工具目录（支持 Windows 大小写不敏感 + Junction 真实路径）。
 */
export function rewriteToolPaths(plan, codexHome, toolsTarget, tools) {
  const homeVariants = new Set([codexHome])
  const realHome = resolveRealPathSafe(codexHome)
  if (realHome && realHome !== codexHome) homeVariants.add(realHome)
  const flags = process.platform === 'win32' ? 'gi' : 'g'

  const replace = (value) => {
    if (typeof value !== 'string') return value
    let out = value
    for (const t of tools) {
      for (const h of homeVariants) {
        const srcBack = join(h, 'tools', t.name)
        const srcSlash = srcBack.replace(/\\/g, '/')
        const dstBack = join(toolsTarget, t.name)
        const dstSlash = dstBack.replace(/\\/g, '/')
        out = out.replace(new RegExp(escapeRegExp(srcBack), flags), dstBack)
        out = out.replace(new RegExp(escapeRegExp(srcSlash), flags), dstSlash)
      }
    }
    return out
  }

  for (const s of plan) {
    s.command = replace(s.command)
    s.args = (s.args ?? []).map(replace)
    if (s.cwd) s.cwd = replace(s.cwd)
    if (s.env) {
      for (const k of Object.keys(s.env)) s.env[k] = replace(s.env[k])
    }
  }
  return plan
}

/**
 * 渲染 mcp-mirror.cordis.yml（可直接放入 local-bundles/<name>/cordis.patch.yml 或合并进 profile）。
 * 对齐 @deepseek-ai/dsh-mcp-client@0.2.x Schema。
 */
export function renderMcpPlan(input) {
  const L = []
  L.push('# codex2dsh 生成的 MCP 配置层（推荐通过 local-bundles 独立挂载，避免 DSH 设置页保存时覆写 cordis.patch.yml）')
  L.push(`# 来源: ${input.source ?? ''} · 幂等键: sha256(config.toml)`)
  L.push('# ⚠️ 若片段含 **** 掩码，请改为环境变量引用后再启用；含明文凭据的文件请勿提交公开仓库')
  L.push('# 每台服务器一个 @deepseek-ai/dsh-mcp-client 实例（serverName 约束: [A-Za-z0-9_-]{1,32}）')
  if (!input.plan || input.plan.length === 0) {
    L.push('# 无待迁移服务器')
    return L.join('\n') + '\n'
  }
  for (const s of input.plan) {
    L.push('- insert:')
    L.push(`    - id: mcp-${s.name}`)
    L.push("      name: '@deepseek-ai/dsh-mcp-client'")
    L.push('      config:')
    L.push(`        serverName: ${renderScalar(s.name)}`)
    if (s.originalName) {
      L.push(`        # 源服务器名 "${s.originalName}" 不符合 DSH 命名规范，已自动规范化为 "${s.name}"`)
    }
    const http = isHttpServer(s)
    if (http) {
      L.push('        transport: streamable-http')
      L.push(`        url: ${renderScalar(s.url ?? '')}`)
      const headerEntries = []
      for (const [k, v] of Object.entries(s.httpHeaders ?? {})) {
        headerEntries.push([k, renderScalar(v)])
      }
      for (const [k, envVar] of Object.entries(s.envHttpHeaders ?? {})) {
        headerEntries.push([k, renderScalar(jsExpr(`process.env.${envVar} || ''`))])
      }
      if (s.bearerTokenEnvVar) {
        const expr = '`Bearer ${process.env.' + s.bearerTokenEnvVar + " || ''}`"
        const idx = headerEntries.findIndex(([k]) => k.toLowerCase() === 'authorization')
        if (idx >= 0) headerEntries[idx] = ['Authorization', renderScalar(jsExpr(expr))]
        else headerEntries.push(['Authorization', renderScalar(jsExpr(expr))])
      }
      if (headerEntries.length > 0) {
        L.push('        headers:')
        for (const [k, rendered] of headerEntries) {
          L.push(`          ${k}: ${rendered}`)
        }
      }
      if (s.httpHeadersHelper) {
        L.push(`        # ⚠️ 源配置含 http_headers_helper（${Array.isArray(s.httpHeadersHelper) ? s.httpHeadersHelper.join(' ') : s.httpHeadersHelper}），请按需改写为 !!js 动态读取`)
      }
    } else {
      L.push('        transport: stdio')
      L.push(`        command: ${renderScalar(s.command)}`)
      if (s.args && s.args.length) {
        L.push('        args:')
        for (const a of s.args) L.push(`          - ${renderScalar(a)}`)
      }
      if (s.cwd) {
        L.push(`        cwd: ${renderScalar(s.cwd)}`)
      }
      const envLines = []
      const existingEnvKeys = new Set()
      for (const [k, v] of Object.entries(s.env ?? {})) {
        existingEnvKeys.add(k)
        envLines.push([k, renderScalar(v)])
      }
      for (const envName of s.envVars ?? []) {
        if (!envName || existingEnvKeys.has(envName)) continue
        existingEnvKeys.add(envName)
        envLines.push([envName, renderScalar(jsExpr(`process.env.${envName} || ''`))])
      }
      if (envLines.length > 0) {
        L.push('        env:')
        for (const [k, rendered] of envLines) L.push(`          ${k}: ${rendered}`)
      }
    }
    if (Number.isFinite(s.toolTimeoutSec) && s.toolTimeoutSec > 0) {
      L.push(`        toolCallTimeoutMs: ${Math.round(s.toolTimeoutSec * 1000)}`)
    }
    L.push('        failOnStartupError: false')
    if (s.secretsMasked) {
      L.push(`        # ⚠️ 该服务器检测到 ${s.secretsMasked} 处敏感值`)
    }
  }
  return L.join('\n') + '\n'
}

/** 幂等判定：目标文件已存在时，内容相同 → 'skip'；不同且未 force → 'conflict' */
export function decideWrite(targetContent, existingContent, force) {
  if (existingContent === null) return 'write'
  if (existingContent === targetContent) return 'skip'
  return force ? 'write' : 'conflict'
}

/**
 * 把 MCP 镜像以独立 Local Bundle 形式安全安装到指定 DSH profile：
 *   $DSH_HOME/profiles/<profile>/local-bundles/<bundleName>/{package.json, cordis.patch.yml}
 *   并幂等登记到 profiles/<profile>/package.json 的 dependencies 与 dsh.profile.bundles
 *   （修改前自动留存 package.json.codex2dsh.bak 备份）。
 */
export function installMcpLocalBundle({
  dshHome,
  profile = 'desktop',
  mirrorContent,
  bundleName = 'codex2dsh-mcp',
  dryRun = false,
  force = true,
  ledgerDir,
}) {
  const dh = resolveDshHome(dshHome)
  const profileDir = join(dh, 'profiles', profile)
  const pkgPath = join(profileDir, 'package.json')
  const items = []
  const warnings = []

  if (!existsSync(profileDir) || !existsSync(pkgPath)) {
    return makeReport({
      ok: false,
      error: `未找到 DSH profile "${profile}"（缺少 ${pkgPath}）`,
      warnings: [`请确认 DSH 已初始化 profile "${profile}"，或检查 DSH_HOME 路径（当前：${dh}）`],
    })
  }

  let pkg
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  } catch (err) {
    return makeReport({
      ok: false,
      error: `无法解析 ${pkgPath}：${err.message}`,
      warnings: [`请先修复 ${pkgPath} 的 JSON 语法错误`],
    })
  }

  const bundleDir = join(profileDir, 'local-bundles', bundleName)
  const bundlePkgPath = join(bundleDir, 'package.json')
  const bundlePatchPath = join(bundleDir, 'cordis.patch.yml')
  const bundlePkgContent = JSON.stringify({
    name: bundleName,
    version: '1.0.0',
    private: true,
    description: '由 codex2dsh 迁移生成的独立 MCP 配置层（免疫设置页覆写 cordis.patch.yml）',
    dsh: {
      bundle: {
        patch: './cordis.patch.yml',
      },
    },
  }, null, 2) + '\n'

  // 检测与其它 local-bundles / cordis.patch.yml 是否存在重复 serverName
  const newServers = extractServerNamesFromYaml(mirrorContent)
  const existingServers = collectProfileMcpServers(profileDir, bundleName)
  const duplicates = newServers.filter((n) => existingServers.has(n))
  if (duplicates.length > 0) {
    warnings.push(
      `profile "${profile}" 的其它配置层已存在同名 MCP 服务器（${duplicates.join(', ')}），重复启用可能导致 DSH 启动时报 duplicate serverName / loader entry id；建议先取消勾选这些项或清理旧配置`,
    )
  }

  const existingPatch = existsSync(bundlePatchPath) ? readFileSync(bundlePatchPath, 'utf8') : null
  const decision = decideWrite(mirrorContent, existingPatch, force)

  if (dryRun) {
    items.push({
      kind: 'config',
      name: `local-bundles/${bundleName}`,
      status: 'previewed',
      target: bundlePatchPath,
      note: `将写入 ${newServers.length} 个 MCP 服务器并登记到 profiles/${profile}/package.json`,
    })
    return makeReport({ items, warnings, previewed: true, yamlPreview: mirrorContent, ledgerPath: ledgerDir })
  }

  if (decision === 'conflict') {
    return makeReport({
      ok: false,
      items: [{ kind: 'config', name: `local-bundles/${bundleName}`, status: 'invalid', target: bundlePatchPath, note: '目标已存在且内容不同（请开启覆盖 force）' }],
      warnings: [...warnings, `目标 ${bundlePatchPath} 已存在且内容不同；如确认更新请勾选覆盖（force: true）`],
      yamlPreview: mirrorContent,
      ledgerPath: ledgerDir,
    })
  }

  mkdirSync(bundleDir, { recursive: true })
  writeFileSync(bundlePkgPath, bundlePkgContent, 'utf8')
  writeFileSync(bundlePatchPath, mirrorContent, 'utf8')

  // 更新 profile/package.json（幂等 + 自动备份）
  const deps = pkg.dependencies && typeof pkg.dependencies === 'object' ? { ...pkg.dependencies } : {}
  const expectedSpec = `file:local-bundles/${bundleName}`
  let pkgChanged = false
  if (deps[bundleName] !== expectedSpec) {
    deps[bundleName] = expectedSpec
    pkg.dependencies = deps
    pkgChanged = true
  }
  if (!pkg.dsh || typeof pkg.dsh !== 'object') pkg.dsh = {}
  if (!pkg.dsh.profile || typeof pkg.dsh.profile !== 'object') pkg.dsh.profile = {}
  const bundles = Array.isArray(pkg.dsh.profile.bundles) ? [...pkg.dsh.profile.bundles] : []
  if (!bundles.includes(bundleName)) {
    bundles.push(bundleName)
    pkg.dsh.profile.bundles = bundles
    pkgChanged = true
  }

  if (pkgChanged) {
    const bakPath = `${pkgPath}.codex2dsh.bak`
    if (!existsSync(bakPath)) {
      copyFileSync(pkgPath, bakPath)
    }
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
  }

  if (ledgerDir) {
    appendLedger(ledgerDir, {
      tool: 'install_mcp_local_bundle',
      source: bundlePatchPath,
      target: pkgPath,
      status: 'migrated',
      note: `profile=${profile} servers=${newServers.length}`,
    })
  }

  items.push({
    kind: 'config',
    name: `local-bundles/${bundleName}`,
    status: decision === 'skip' && !pkgChanged ? 'skipped' : 'migrated',
    target: bundlePatchPath,
    note: `已写入 ${newServers.length} 个 MCP 服务器到 ${bundlePatchPath}${pkgChanged ? `，并已登记到 profiles/${profile}/package.json` : '（profile 已登记）'}`,
  })

  return makeReport({
    items,
    warnings,
    nextSteps: [`重启 DSH（或刷新 ${profile} profile）即可生效；如需回滚可从 profiles/${profile}/package.json 移除 "${bundleName}"`],
    yamlPreview: mirrorContent,
    ledgerPath: ledgerDir,
  })
}

/** 收集 profile 下（排除指定 bundle）已配置的所有 dsh-mcp-client serverName */
function collectProfileMcpServers(profileDir, excludeBundle) {
  const found = new Set()
  const patchPath = join(profileDir, 'cordis.patch.yml')
  if (existsSync(patchPath)) {
    try {
      for (const n of extractServerNamesFromYaml(readFileSync(patchPath, 'utf8'))) found.add(n)
    } catch { /* ignore */ }
  }
  const lbRoot = join(profileDir, 'local-bundles')
  if (existsSync(lbRoot)) {
    try {
      for (const e of readdirSync(lbRoot, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name === excludeBundle) continue
        const p = join(lbRoot, e.name, 'cordis.patch.yml')
        if (existsSync(p)) {
          for (const n of extractServerNamesFromYaml(readFileSync(p, 'utf8'))) found.add(n)
        }
      }
    } catch { /* ignore */ }
  }
  return found
}

/** 从 YAML 文本提取所有 serverName */
export function extractServerNamesFromYaml(text) {
  const servers = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*serverName:\s*(.+?)\s*$/.exec(line)
    if (m) {
      const name = m[1].replace(/^['"]|['"]$/g, '')
      if (name) servers.push(name)
    }
  }
  return [...new Set(servers)]
}

/**
 * 执行 MCP 镜像迁移（工具层、面板路由与 CLI 共用的编排）。
 */
export async function runMcpMigration(args = {}, opts = {}) {
  const codexHome = resolveCodexHome(args.codexHome)
  const dshHome = resolveDshHome(args.dshHome)
  const configPath = join(codexHome, 'config.toml')
  if (!existsSync(configPath)) {
    return makeReport({
      ok: false,
      error: `未找到 Codex 配置文件：${configPath}`,
      warnings: [`未找到 ${configPath}，请确认 Codex 配置目录是否正确`],
    })
  }

  let source
  try {
    source = readFileSync(configPath, 'utf8')
  } catch (err) {
    return makeReport({
      ok: false,
      error: `无法读取 ${configPath}：${err.message}`,
      warnings: [`读取 ${configPath} 失败：${err.message}`],
    })
  }

  if (args.expectedHash) {
    if (sha256(source) !== args.expectedHash.toLowerCase()) {
      return makeReport({
        ok: false,
        error: 'expectedHash 与源文件 SHA-256 不匹配',
        warnings: ['expectedHash 与源文件 SHA-256 不匹配，拒绝执行'],
      })
    }
  }

  const { config, partial } = parseCodexConfig(source)
  const { plan, excluded, excludedReasons, maskedCount } = buildMcpPlan(config, {
    excludeRuntime: args.excludeRuntime !== false,
    excludeDisabled: args.excludeDisabled !== false,
    include: args.include,
    exclude: args.exclude,
    maskSecrets: args.maskSecrets === true,
  })

  // 校验每条待迁移服务器的必填字段（stdio 需 command；http 需 url）
  const warnings = []
  const validPlan = []
  const invalidItems = []
  for (const s of plan) {
    const http = isHttpServer(s)
    if (http && !s.url) {
      invalidItems.push({ kind: 'mcp', name: s.name, status: 'invalid', note: 'HTTP MCP 缺少 url，已跳过' })
      warnings.push(`MCP "${s.name}" 为 HTTP 类型但缺少 url，已跳过`)
      continue
    }
    if (!http && !s.command) {
      invalidItems.push({ kind: 'mcp', name: s.name, status: 'invalid', note: 'stdio MCP 缺少 command，已跳过' })
      warnings.push(`MCP "${s.name}" 为 stdio 类型但缺少 command，已跳过`)
      continue
    }
    if (s.originalName) {
      warnings.push(`MCP "${s.originalName}" 名称不满足 DSH serverName 规范（[A-Za-z0-9_-]{1,32}），已自动规范化为 "${s.name}"`)
    }
    validPlan.push(s)
  }

  // 本地工具迁移（mcp-toolbox 等）：检测 → （apply 时）复制 → 路径重写
  const migrateTools = args.migrateTools !== false
  const toolsTarget = args.toolsTarget || join(resolveCodex2dshHome(args.dshHome), 'tools')
  const tools = migrateTools ? detectLocalTools(codexHome, validPlan) : []
  const toolItems = []
  if (tools.length) {
    for (const t of tools) {
      const dst = join(toolsTarget, t.name)
      const dstExists = existsSync(dst)
      if (!args.apply) {
        toolItems.push({
          kind: 'tool',
          name: t.name,
          status: 'previewed',
          target: dst,
          note: `${(t.size / 1024).toFixed(1)} KB → ${dst}（镜像中的路径将同步重写）`,
        })
      } else if (dstExists && args.force !== true) {
        toolItems.push({
          kind: 'tool',
          name: t.name,
          status: 'skipped',
          target: dst,
          note: '目标工具目录已存在，跳过（勾选覆盖 force 可刷新）',
        })
      } else {
        try {
          mkdirSync(dirname(dst), { recursive: true })
          cpSync(t.dir, dst, { recursive: true, force: true })
          if (opts.ledgerDir) {
            appendLedger(opts.ledgerDir, {
              tool: 'migrate_codex_tools',
              source: t.dir,
              target: dst,
              status: 'migrated',
            })
          }
          toolItems.push({
            kind: 'tool',
            name: t.name,
            status: 'migrated',
            target: dst,
            note: `已迁移本地工具目录（${(t.size / 1024).toFixed(1)} KB）`,
          })
        } catch (err) {
          toolItems.push({
            kind: 'tool',
            name: t.name,
            status: 'invalid',
            target: dst,
            note: `工具目录复制失败（可能正在被占用）：${err.message}`,
          })
          warnings.push(`本地工具 "${t.name}" 复制失败：${err.message}`)
        }
      }
    }
    rewriteToolPaths(validPlan, codexHome, toolsTarget, tools)
  }

  const target = resolveMcpMirrorPath(args.outPath, args.dshHome)
  const content = renderMcpPlan({ plan: validPlan, source: configPath })

  const reasonLabel = (r) => {
    if (r === 'runtime') return 'Codex 运行时自带服务器，默认跳过'
    if (r === 'disabled') return '在 Codex 中已禁用（enabled = false），跳过'
    return '未勾选（include/exclude 过滤），跳过'
  }

  const items = [
    ...toolItems,
    ...validPlan.map((s) => ({
      kind: 'mcp',
      name: s.name,
      status: args.apply ? 'generated' : 'generated',
      target,
      secretsMasked: s.secretsMasked ?? 0,
      note: isHttpServer(s)
        ? `streamable-http ${s.url}${s.bearerTokenEnvVar ? `（Bearer: $${s.bearerTokenEnvVar}）` : ''}${s.secretsMasked ? (args.maskSecrets ? '（含脱敏值）' : '（含原样迁移敏感值）') : ''}`
        : `stdio ${s.command}${s.secretsMasked ? (args.maskSecrets ? '（含脱敏值，请改环境变量）' : '（含原样迁移的敏感值）') : ''}`,
    })),
    ...invalidItems,
  ]
  for (const name of excluded) {
    items.push({ kind: 'mcp', name, status: 'skipped', note: reasonLabel(excludedReasons[name]) })
  }
  for (const p of partial) {
    items.push({ kind: 'mcp', name: p, status: 'invalid', note: '未识别的 TOML 字段，仅部分解析，请人工确认' })
  }

  // 空选择显式提示
  if (Array.isArray(args.include) && args.include.length === 0) {
    warnings.push('当前未勾选任何 MCP 服务器（include 为空），未生成服务器条目')
  }

  if (!args.apply) {
    if (maskedCount && !args.maskSecrets) warnings.push(`共 ${maskedCount} 处敏感值将按原样迁移（如需脱敏请开启 maskSecrets）`)
    if (maskedCount && args.maskSecrets) warnings.push(`共脱敏 ${maskedCount} 处敏感值`)
    if (tools.length) warnings.push(`${tools.length} 个本地工具目录将随镜像迁移并重写路径`)
    return makeReport({ items, previewed: true, warnings, yamlPreview: content, ledgerPath: opts.ledgerDir })
  }

  // 幂等：内容相同跳过；不同且未 force 拒绝覆盖
  const existing = existsSync(target) ? readFileSync(target, 'utf8') : null
  const decision = decideWrite(content, existing, args.force === true)
  if (decision === 'skip') {
    return makeReport({
      items,
      warnings: [...warnings, '目标文件内容未变化，已幂等跳过'],
      yamlPreview: content,
      ledgerPath: opts.ledgerDir,
    })
  }
  if (decision === 'conflict') {
    const msg = `目标文件已存在且内容不同（${target}）；请勾选「覆盖已有冲突（force）」后重试，或点击预览比对差异`
    return makeReport({
      ok: false,
      error: msg,
      items,
      warnings: [...warnings, msg],
      yamlPreview: content,
      ledgerPath: opts.ledgerDir,
    })
  }

  try {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, 'utf8')
  } catch (err) {
    const msg = `写入 ${target} 失败：${err.message}`
    return makeReport({ ok: false, error: msg, items, warnings: [...warnings, msg], yamlPreview: content, ledgerPath: opts.ledgerDir })
  }

  if (opts.ledgerDir) {
    appendLedger(opts.ledgerDir, {
      tool: 'migrate_codex_mcp',
      source: configPath,
      target,
      status: 'generated',
      maskedCount,
    })
  }

  if (maskedCount && !args.maskSecrets) {
    warnings.push(`共 ${maskedCount} 处敏感值已按原样迁移；请审阅 ${target} 后挂载进 profile（含密钥文件请勿提交公开仓库）`)
  }
  if (maskedCount && args.maskSecrets) {
    warnings.push(`共脱敏 ${maskedCount} 处敏感值；请改为环境变量引用后再启用`)
  }

  // 可选：同步安装为 DSH 0.3 独立 local-bundle
  const nextSteps = [`审阅 ${target}，或使用「安装为独立 Local Bundle」一键安全挂载到 DSH profile`]
  if (args.installBundle && args.profile) {
    const bRes = installMcpLocalBundle({
      dshHome,
      profile: args.profile,
      mirrorContent: content,
      bundleName: args.bundleName || 'codex2dsh-mcp',
      force: true,
      ledgerDir: opts.ledgerDir,
    })
    items.push(...bRes.items)
    warnings.push(...bRes.warnings)
    if (!bRes.ok) {
      return makeReport({ ok: false, error: bRes.error, items, warnings, yamlPreview: content, ledgerPath: opts.ledgerDir })
    }
    nextSteps.length = 0
    nextSteps.push(...(bRes.nextSteps ?? []))
  }

  return makeReport({ items, warnings, nextSteps, yamlPreview: content, ledgerPath: opts.ledgerDir })
}

/** 从 mcp-mirror.cordis.yml 提取服务器名 */
export function readMirrorServerNames(mirrorPath) {
  if (!mirrorPath || !existsSync(mirrorPath)) return []
  try {
    return extractServerNamesFromYaml(readFileSync(mirrorPath, 'utf8'))
  } catch {
    return []
  }
}
