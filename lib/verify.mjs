// lib/verify.mjs —— 迁移可调用性验证（MCP 合并/Local Bundle / 工具可执行 / AGENTS 引用 / 插件重复加载）
//
// 核心升级（v1.0.0）：
//   1. scanProfileMcpMerge 同时识别 cordis.patch.yml 与 DSH 0.3 local-bundles/*/cordis.patch.yml
//      （不再把本机 dsh-migration-mcp / codex2dsh-mcp 独立 bundle 误报为“未合并”！）；
//   2. commandResolvable 在 Windows 下读取真实 process.env.PATHEXT；
//   3. scanProfilePluginDuplicates 同时覆盖 node_modules 与 local-bundles；
//   4. AGENTS.md 引用校验对照 DSH 侧全部有效 MCP 服务器（mirror + profile patch + local-bundles）。

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { makeReport } from './report.mjs'
import { extractServerNamesFromYaml, readMirrorServerNames } from './mcp.mjs'
import { adaptCodexReferences, dshMcpServers } from './instructions.mjs'
import { resolveCodexHome, resolveDshHome } from './paths.mjs'

const GLOBAL_INSTRUCTIONS_FILE_NAME = 'AGENTS.md'

/**
 * 判断启动命令可解析：绝对路径 → 文件必须存在；裸命令 → 在 PATH 中查找（Windows 读取 PATHEXT）。
 */
export function commandResolvable(command) {
  if (!command) return false
  if (/[\\/]/.test(command) || /^[A-Za-z]:/.test(command)) return existsSync(command)
  const exts = process.platform === 'win32'
    ? ['', ...String(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD;.PS1').split(';').filter(Boolean).map((e) => e.toLowerCase())]
    : ['']
  const uniqueExts = [...new Set(exts)]
  for (const dir of String(process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const ext of uniqueExts) {
      try {
        if (existsSync(join(dir, command + ext))) return true
      } catch { /* ignore */ }
    }
  }
  return false
}

/** 解析 mirror/cordis.patch.yml 中每个 MCP 服务器的连接详情 */
export function readMirrorServersDetail(mirrorPath) {
  if (!mirrorPath || !existsSync(mirrorPath)) return []
  let text = ''
  try {
    text = readFileSync(mirrorPath, 'utf8')
  } catch {
    return []
  }
  const strip = (s) => s.replace(/^['"]|['"]$/g, '')
  const out = []
  let current = null
  let inArgs = false
  for (const line of text.split(/\r?\n/)) {
    const idMatch = /^\s*- id:\s*(.+)$/.exec(line)
    if (idMatch) {
      current = { name: strip(idMatch[1]).replace(/^mcp-/, ''), command: null, configPath: null, transport: null, url: null }
      out.push(current)
      inArgs = false
      continue
    }
    if (!current) continue
    const keyOnlyMatch = /^\s*([A-Za-z0-9_.-]+):\s*$/.exec(line)
    if (keyOnlyMatch) {
      inArgs = keyOnlyMatch[1] === 'args'
      continue
    }
    const valMatch = /^\s*([A-Za-z0-9_.-]+):\s*(.+)$/.exec(line)
    if (valMatch) {
      const key = valMatch[1]
      const value = strip(valMatch[2])
      if (key === 'serverName') current.name = value
      else if (key === 'transport') current.transport = value
      else if (key === 'command') current.command = value
      else if (key === 'url') current.url = value
      inArgs = key === 'args'
      continue
    }
    if (inArgs) {
      const itemMatch = /^\s*-\s*(.+)$/.exec(line)
      if (itemMatch) {
        const val = strip(itemMatch[1])
        if (val && !val.startsWith('--') && /[\\/]/.test(val) && /\.(yaml|yml|exe|cmd|bat|json)$/i.test(val)) {
          current.configPath = current.configPath ?? val
        }
      }
    }
  }
  return out
}

/**
 * 扫描 $DSH_HOME/profiles/ 下各 profile 的 MCP 合并状态：
 * 同时检查 cordis.patch.yml 与 DSH 0.3 local-bundles/*（含登记在 package.json 的 bundle）。
 */
export function scanProfileMcpMerge(dshHome) {
  const profilesRoot = join(dshHome, 'profiles')
  const out = []
  if (!existsSync(profilesRoot)) return out
  for (const e of readdirSync(profilesRoot, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const profileDir = join(profilesRoot, e.name)
    const patchPath = join(profileDir, 'cordis.patch.yml')
    const pkgPath = join(profileDir, 'package.json')
    const hasPatchFile = existsSync(patchPath)
    const hasPkgFile = existsSync(pkgPath)
    if (!hasPatchFile && !hasPkgFile) continue

    let text = ''
    if (hasPatchFile) {
      try { text = readFileSync(patchPath, 'utf8') } catch { text = '' }
    }
    const patchHasMcp = /(?:^|\n)\s*-\s*insert:/.test(text) && text.includes('dsh-mcp-client')

    // 扫描 local-bundles 下包含 dsh-mcp-client 的独立 bundle
    let registeredBundles = []
    if (hasPkgFile) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
        registeredBundles = Array.isArray(pkg.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : []
      } catch { registeredBundles = [] }
    }
    const localMcpBundles = []
    const lbRoot = join(profileDir, 'local-bundles')
    if (existsSync(lbRoot)) {
      try {
        for (const lb of readdirSync(lbRoot, { withFileTypes: true })) {
          if (!lb.isDirectory()) continue
          const lbPatch = join(lbRoot, lb.name, 'cordis.patch.yml')
          if (!existsSync(lbPatch)) continue
          const lbText = readFileSync(lbPatch, 'utf8')
          if (lbText.includes('dsh-mcp-client')) {
            const servers = extractServerNamesFromYaml(lbText)
            localMcpBundles.push({
              name: lb.name,
              patchPath: lbPatch,
              registered: registeredBundles.includes(lb.name),
              servers,
            })
          }
        }
      } catch { /* ignore */ }
    }

    const activeBundle = localMcpBundles.find((b) => b.registered)
    const merged = patchHasMcp || Boolean(activeBundle)
    const mergeMode = activeBundle ? `local-bundle(${activeBundle.name})` : (patchHasMcp ? 'cordis.patch.yml' : 'none')

    out.push({
      profile: e.name,
      patchPath,
      merged,
      mergeMode,
      localMcpBundles,
      empty: text.trim() === '[]' || text.trim() === '',
      insertCount: (text.match(/(?:^|\n)\s*-\s*insert:/g) ?? []).length,
    })
  }
  return out
}

/** 提取文本中的 insert entry id */
function extractInsertIds(text) {
  const ids = []
  const re = /^\s*-\s*id:\s*([A-Za-z0-9_.-]+)\s*$/gm
  let m
  while ((m = re.exec(text))) ids.push(m[1])
  return ids
}

/** 检测 profile 的插件重复加载（同时支持 node_modules 与 local-bundles） */
export function scanProfilePluginDuplicates(dshHome, profile) {
  const profileDir = join(dshHome, 'profiles', profile)
  const pkgPath = join(profileDir, 'package.json')
  if (!existsSync(pkgPath)) return []
  let pkg = null
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  } catch {
    return []
  }
  const bundles = Array.isArray(pkg.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : []
  if (bundles.length === 0) return []
  const patchPath = join(profileDir, 'cordis.patch.yml')
  const manualIds = existsSync(patchPath) ? extractInsertIds(readFileSync(patchPath, 'utf8')) : []

  const seenBundleIds = new Map()
  const issues = []

  const resolveBundleDir = (bundle) => {
    const depSpec = pkg.dependencies?.[bundle]
    if (typeof depSpec === 'string' && depSpec.startsWith('file:')) {
      const localPath = join(profileDir, depSpec.slice('file:'.length))
      if (existsSync(localPath)) return localPath
    }
    const nmPath = join(profileDir, 'node_modules', ...bundle.split('/'))
    if (existsSync(nmPath)) return nmPath
    return null
  }

  for (const bundle of bundles) {
    const bundleDir = resolveBundleDir(bundle)
    if (!bundleDir) continue
    const bp = join(bundleDir, 'package.json')
    if (!existsSync(bp)) continue
    let bpkg = null
    try {
      bpkg = JSON.parse(readFileSync(bp, 'utf8'))
    } catch {
      continue
    }
    const patchRel = bpkg.dsh?.bundle?.patch
    if (typeof patchRel !== 'string') continue
    const bundlePatchPath = join(bundleDir, patchRel)
    if (!existsSync(bundlePatchPath)) continue
    const ids = extractInsertIds(readFileSync(bundlePatchPath, 'utf8'))
    for (const id of ids) {
      if (manualIds.includes(id)) {
        issues.push({
          id,
          bundle,
          note: `手动 patch 与 bundle「${bundle}」重复加载（insert id=${id}；请从 cordis.patch.yml 移除手动 insert 行，否则会报 duplicate loader entry id "${id}"）`,
        })
      }
      if (seenBundleIds.has(id)) {
        issues.push({
          id,
          bundle,
          note: `bundle「${bundle}」与「${seenBundleIds.get(id)}」声明了重复的 insert id="${id}"，可能导致启动失败`,
        })
      } else {
        seenBundleIds.set(id, bundle)
      }
    }
  }
  return issues
}

/** 迁移可调用性验证（只读） */
export async function verifyMigration(codexHome, dshHome, opts = {}) {
  const ch = codexHome || resolveCodexHome()
  const dh = dshHome || resolveDshHome()
  const items = []
  const warnings = []
  const mirrorPath = join(dh, 'codex2dsh', 'mcp-mirror.cordis.yml')

  // 1) mirror 与服务器
  const mirrorExists = existsSync(mirrorPath)
  const mirrorServers = readMirrorServerNames(mirrorPath)
  const allDshServers = dshMcpServers(dh)
  items.push({
    kind: 'config',
    name: 'mcp-mirror.cordis.yml',
    status: mirrorExists ? 'migrated' : 'skipped',
    note: mirrorExists
      ? `镜像片段已生成（${mirrorServers.length} 个服务器，${mirrorPath}）`
      : '镜像片段尚未生成：可运行 MCP 迁移生成镜像或安装 Local Bundle',
  })
  if (mirrorExists && mirrorServers.length === 0) {
    warnings.push('镜像片段存在但未解析出任何服务器：内容可能为空或被破坏，请重新生成')
  }

  // 2) profile 合并状态（cordis.patch.yml + local-bundles）
  const profiles = scanProfileMcpMerge(dh)
  if (profiles.length === 0) {
    warnings.push(`未找到任何 DSH profile（${join(dh, 'profiles')} 为空）：无法确认 MCP 是否已挂载`)
  }
  for (const p of profiles) {
    let note
    if (p.merged && p.mergeMode.startsWith('local-bundle')) {
      const b = p.localMcpBundles.find((x) => x.registered)
      note = `已通过独立 Local Bundle「${b.name}」安全挂载 ${b.servers.length} 个 MCP 服务器（免疫设置页覆写）`
    } else if (p.merged) {
      note = `cordis.patch.yml 已合并 dsh-mcp-client（${p.patchPath}）`
    } else if (p.localMcpBundles.length > 0) {
      note = `发现未登记的本地 MCP bundle（${p.localMcpBundles.map((b) => b.name).join(', ')}），请登记到 package.json 的 dsh.profile.bundles`
    } else {
      note = p.empty
        ? 'cordis.patch.yml 为空且无 MCP local-bundle：DSH 中 MCP 尚未加载'
        : 'profile 未包含 dsh-mcp-client：请通过「安装为独立 Local Bundle」挂载或合并 mirror 片段后重启 DSH'
    }
    items.push({ kind: 'config', name: `profile ${p.profile}`, status: p.merged ? 'migrated' : 'skipped', note })
    const dupes = scanProfilePluginDuplicates(dh, p.profile)
    for (const d of dupes) {
      items.push({ kind: 'config', name: `duplicate:${d.id}`, status: 'invalid', note: d.note })
      warnings.push(`profile ${p.profile}：${d.note}`)
    }
  }
  if (profiles.length > 0 && profiles.every((p) => !p.merged)) {
    warnings.push('所有 profile 均未合并/未加载 MCP 配置：推荐使用「安装为独立 Local Bundle」挂载到目标 profile 后重启 DSH')
  }

  // 3) 工具可执行性：检查 mirror 中每台服务器（若无 mirror 但有 active local-bundle 则检查 bundle）
  const detailSources = mirrorExists
    ? [mirrorPath]
    : profiles.flatMap((p) => p.localMcpBundles.filter((b) => b.registered).map((b) => b.patchPath))
  const seenServerNames = new Set()
  for (const srcPath of detailSources) {
    const details = readMirrorServersDetail(srcPath)
    for (const s of details) {
      if (seenServerNames.has(s.name)) continue
      seenServerNames.add(s.name)
      if (s.transport === 'streamable-http') {
        const urlOk = Boolean(s.url && /^https?:\/\//i.test(s.url))
        items.push({
          kind: 'tool',
          name: s.name,
          status: urlOk ? 'migrated' : 'invalid',
          note: `transport=streamable-http（url=${s.url ?? '?'}）`,
        })
        if (!urlOk) warnings.push(`HTTP MCP 服务器 ${s.name} 的 URL 无效：${s.url ?? '（空）'}`)
        continue
      }
      const cmdOk = s.command ? commandResolvable(s.command) : false
      const cfgOk = s.configPath ? existsSync(s.configPath) : true
      items.push({
        kind: 'tool',
        name: s.name,
        status: cmdOk && cfgOk ? 'migrated' : 'invalid',
        note: `command=${s.command ?? '?'}（${cmdOk ? '可执行' : '缺失'}）` + (s.configPath ? `；config=${s.configPath}（${cfgOk ? '存在' : '缺失'}）` : ''),
      })
      if (!cmdOk) warnings.push(`服务器 ${s.name} 的启动命令不存在：${s.command}（工具未随迁或 PATH 缺失）`)
      if (s.configPath && !cfgOk) warnings.push(`服务器 ${s.name} 的配置文件不存在：${s.configPath}`)
    }
  }

  // 4) AGENTS.md 引用校验（对照 DSH 侧全部 MCP 服务器）
  const agentsPath = join(dh, GLOBAL_INSTRUCTIONS_FILE_NAME)
  if (existsSync(agentsPath)) {
    const adapt = adaptCodexReferences(readFileSync(agentsPath, 'utf8'), {
      codexHome: ch,
      dshHome: dh,
      mcpServers: allDshServers,
    })
    items.push({
      kind: 'instruction',
      name: 'AGENTS.md 引用校验',
      status: adapt.warnings.length === 0 ? 'migrated' : 'invalid',
      note: adapt.warnings.length === 0
        ? `所有 MCP/工具引用在 DSH 配置中均成立（对照 ${allDshServers.length} 个服务器）`
        : `${adapt.warnings.length} 条潜在失效引用（见警告）`,
    })
    warnings.push(...adapt.warnings.map((w) => `AGENTS.md：${w}`))
    if (adapt.changes.length > 0) {
      warnings.push(`AGENTS.md 中仍有 ${adapt.changes.length} 处 Codex 工具路径未改写（建议重新运行指令迁移 --apply）`)
    }
  } else {
    items.push({ kind: 'instruction', name: 'AGENTS.md', status: 'skipped', note: 'DSH 用户全局指令未迁移（$DSH_HOME/AGENTS.md 缺失）' })
  }

  return makeReport({ items, warnings, ledgerPath: opts.ledgerDir })
}
