// lib/panel.mjs —— Web 面板 HTTP 路由（供 DSH 插件面板与独立 `codex2dsh ui` 共用）
//
// 路由清单：
//   GET  /codex2dsh/status               → 资产全览、详细可勾选清单、DSH profiles、dsh-mnemon/dsh-chat-import 检测
//   POST /codex2dsh/preview              → 全资产零副作用预览
//   POST /codex2dsh/migrate              → 统一迁移分发（mcp/skills/instructions/memory/memory-import/config/sessions/doctor/verify/ledger）
//   POST /codex2dsh/install-mcp-bundle   → 将 MCP 镜像安装为 DSH 0.3 独立 local-bundle（防设置页覆写）
//   POST /codex2dsh/backfill-titles      → 标题回填（宿主内走 sessionPersistence；独立模式下自动退回只读扫描）
//   POST /codex2dsh/repair-titles        → 坏标题帧扫描与修复（独立/宿主外支持 apply；宿主内仅允许只读预览）
//   POST /codex2dsh/regroup              → 非工作区会话归组（宿主内走 planRegroup；独立模式走 scanRegroupStandalone）

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { scanCodexHome } from './scan.mjs'
import { readLedgerSafe } from './ledger.mjs'
import { makeReport } from './report.mjs'
import {
  buildMcpPlan,
  detectLocalTools,
  installMcpLocalBundle,
  isHttpServer,
  isRuntimeServer,
  renderMcpPlan,
  runMcpMigration,
  sanitizeServerName,
} from './mcp.mjs'
import { parseCodexConfig } from './config.mjs'
import { analyzeSkills, planSkillsMigration, migrateSkills } from './skills.mjs'
import { planInstructionsMigration, migrateInstructions } from './instructions.mjs'
import {
  analyzeMemory,
  importMemoryToMnemon,
  planMemoryMigration,
  migrateMemory,
} from './memory.mjs'
import { buildConfigSuggestions } from './settings.mjs'
import { runDoctor } from './doctor.mjs'
import { findImportCodex, planSessionsMigration, scanSessions } from './delegate.mjs'
import {
  planTitleBackfill,
  repairBadTitleFrames,
  scanTitleBackfillStandalone,
} from './title.mjs'
import { scanProfileMcpMerge, verifyMigration } from './verify.mjs'
import { planRegroup, scanRegroupStandalone } from './regroup.mjs'
import {
  resolveAgentsHome,
  resolveCodexHome,
  resolveDshHome,
  resolveDshSkillsDir,
  resolveMcpMirrorPath,
  resolveMnemonRoot,
  resolveRealPathSafe,
} from './paths.mjs'

const here = dirname(fileURLToPath(import.meta.url))
let PKG_VERSION = '1.0.0'
try {
  PKG_VERSION = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')).version || '1.0.0'
} catch { /* ignore */ }

/** 读取请求体：优先 req.body（测试桩友好），否则收集 data 事件流（上限 2MB） */
export function readBody(req) {
  return new Promise((resolve) => {
    if (req && typeof req.body === 'string') {
      resolve(req.body)
      return
    }
    if (!req || typeof req.on !== 'function') {
      resolve('')
      return
    }
    let text = ''
    let overflow = false
    req.on('data', (chunk) => {
      if (overflow) return
      text += chunk
      if (text.length > 2 * 1024 * 1024) overflow = true
    })
    req.on('end', () => resolve(overflow ? '' : text))
    req.on('error', () => resolve(text))
  })
}

/** 解析 JSON body（失败返回空对象） */
export async function parseBody(req) {
  const text = await readBody(req)
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

/** 解析 URL query 参数（支持测试桩省略 req.url） */
function parseQuery(req) {
  const rawUrl = typeof req?.url === 'string' ? req.url : ''
  const idx = rawUrl.indexOf('?')
  if (idx < 0) return {}
  const params = new URLSearchParams(rawUrl.slice(idx + 1))
  const out = {}
  for (const [k, v] of params.entries()) out[k] = v
  return out
}

/** 统一 JSON 响应 */
function json(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

/** 面板动作分发（带耗时统计与统一结构化返回） */
export async function runPanelAction(action, body = {}, opts = {}) {
  const startedAt = Date.now()
  const ledgerDir = opts.ledgerDir
  const codexHome = resolveCodexHome(body.codexHome)
  const dshHome = resolveDshHome(body.dshHome)
  const agentsHome = resolveAgentsHome(body.agentsHome)
  const apply = body.apply === true

  let report
  switch (action) {
    case 'mcp':
      report = await runMcpMigration({
        codexHome,
        dshHome,
        outPath: body.outPath,
        excludeRuntime: body.excludeRuntime !== false,
        excludeDisabled: body.excludeDisabled !== false,
        force: body.force === true,
        expectedHash: body.expectedHash,
        apply,
        maskSecrets: body.maskSecrets === true,
        include: body.include,
        exclude: body.exclude,
        migrateTools: body.migrateTools !== false,
        toolsTarget: body.toolsTarget,
        installBundle: body.installBundle === true,
        profile: body.profile,
        bundleName: body.bundleName,
      }, { ledgerDir })
      break

    case 'skills': {
      const skillsDir = join(codexHome, 'skills')
      if (!existsSync(skillsDir)) {
        report = makeReport({ ok: false, error: `未找到技能目录 ${skillsDir}`, warnings: [`未找到技能目录 ${skillsDir}`] })
        break
      }
      const skillsTargetDir = body.skillsTarget === 'dsh' ? resolveDshSkillsDir(dshHome) : undefined
      const sel = { include: body.include, exclude: body.exclude }
      report = apply
        ? await migrateSkills(skillsDir, agentsHome, {
            skillsTargetDir,
            fixFrontmatter: body.fixFrontmatter === true,
            force: body.force === true,
            ledgerDir,
            ...sel,
          })
        : await planSkillsMigration(skillsDir, {
            agentsHome,
            skillsTargetDir,
            fixFrontmatter: body.fixFrontmatter === true,
            ...sel,
          })
      break
    }

    case 'instructions':
      report = apply
        ? await migrateInstructions(codexHome, dshHome, { force: body.force === true, ledgerDir })
        : await planInstructionsMigration(codexHome, { dshHome })
      break

    case 'memory': {
      const outDir = body.outDir || join(dshHome, 'memories', 'codex')
      report = apply
        ? await migrateMemory(codexHome, outDir, { force: body.force === true, ledgerDir })
        : await planMemoryMigration(codexHome)
      break
    }

    case 'memory-import':
      report = await importMemoryToMnemon({
        codexHome,
        dshHome,
        mnemonRoot: body.mnemonRoot,
        dryRun: !apply,
        force: body.force === true,
        ledgerDir,
      })
      break

    case 'config': {
      const { report: cfgRep, suggestions, yamlText } = await buildConfigSuggestions(codexHome, {
        apply,
        outPath: body.outPath,
        force: body.force === true,
        dshHome,
        ledgerDir,
      })
      report = {
        ...cfgRep,
        ...(suggestions ? { suggestions } : {}),
        ...(yamlText ? { yamlPreview: yamlText } : {}),
      }
      break
    }

    case 'sessions':
      report = await planSessionsMigration(codexHome, opts.ctx ?? null, {
        preview: body.preview === true || !apply,
        budget: body.budget,
        restamp: body.restamp === true,
        stageZst: body.stageZst === true,
        dshHome,
        ledgerDir,
      })
      break

    case 'doctor':
      report = await runDoctor(codexHome, { ledgerDir, dshHome, agentsHome })
      break

    case 'verify':
      report = await verifyMigration(codexHome, dshHome, { ledgerDir })
      break

    case 'ledger': {
      const { entries, corrupted, error } = readLedgerSafe(ledgerDir)
      report = {
        ok: !corrupted,
        entries: entries.slice(-40),
        total: entries.length,
        ledgerPath: join(ledgerDir, 'ledger.json'),
        ...(corrupted ? { error: `台账损坏：${error}`, warnings: [`台账损坏：${error}`] } : { warnings: [] }),
      }
      break
    }

    default:
      report = makeReport({ ok: false, error: `未知动作：${action}`, warnings: [`未知动作：${action}`] })
  }

  return {
    ...report,
    action,
    durationMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  }
}

/** 全资产预览（零副作用） */
export async function previewAll(body = {}, opts = {}) {
  const codexHome = resolveCodexHome(body.codexHome)
  const items = []
  const warnings = []
  const { items: scanItems, warnings: scanWarnings, sessionStats, realPath } = scanCodexHome(codexHome)
  items.push(...scanItems.filter((i) => i.kind !== 'secret' && i.kind !== 'config'))
  warnings.push(...scanWarnings)
  for (const i of scanItems.filter((x) => x.kind === 'secret')) items.push(i)
  const report = makeReport({ items, warnings, previewed: true, ledgerPath: opts.ledgerDir })
  report.sessionStats = sessionStats
  if (realPath && realPath !== codexHome) report.realPath = realPath
  return report
}

/** 构建详细可勾选清单（供新版 UI 丰富展示 + 兼容旧版数组字段） */
export async function buildSelectable(codexHome, dshHome, agentsHome) {
  const mcp = []
  const mcpDetails = []
  const configPath = join(codexHome, 'config.toml')
  let tools = []
  let toolsDetails = []

  if (existsSync(configPath)) {
    const { config } = parseCodexConfig(readFileSync(configPath, 'utf8'))
    const { plan } = buildMcpPlan(config, { excludeRuntime: true, excludeDisabled: true })
    mcp.push(...plan.map((s) => s.name))

    // 详细清单涵盖所有非运行时服务器（包含已禁用项，方便 UI 显示状态）
    for (const [rawName, server] of Object.entries(config.mcpServers ?? {})) {
      if (isRuntimeServer({ name: rawName, command: server.command, env: server.env })) continue
      const http = isHttpServer(server)
      const { name: safeName, changed: nameNormalized } = sanitizeServerName(rawName)
      const singlePlan = buildMcpPlan({ mcpServers: { [rawName]: server } }, { excludeRuntime: false, excludeDisabled: false })
      const maskedCount = singlePlan.maskedCount
      mcpDetails.push({
        name: rawName,
        safeName,
        nameNormalized,
        enabled: server.enabled !== false,
        transport: http ? 'streamable-http' : 'stdio',
        endpoint: http ? (server.url || '') : (server.command || ''),
        argsCount: Array.isArray(server.args) ? server.args.length : 0,
        secretsCount: maskedCount,
        hasBearerEnv: Boolean(server.bearerTokenEnvVar),
        partial: Array.isArray(server._partial) ? server._partial : [],
      })
    }

    const detected = detectLocalTools(codexHome, plan)
    tools = detected.map((t) => t.name)
    toolsDetails = detected.map((t) => ({ name: t.name, dir: t.dir, size: t.size }))
  }

  const skillsDir = join(codexHome, 'skills')
  const skillEntries = existsSync(skillsDir)
    ? await analyzeSkills(skillsDir, { skillsTargetDir: resolveDshSkillsDir(dshHome) })
    : []
  const candidateSkills = skillEntries.filter((e) => e.kind === 'skill')
  const skills = candidateSkills.filter((e) => e.status === 'ok' || e.note?.includes('幂等')).map((e) => e.name)
  const skillsDetails = candidateSkills.map((e) => ({
    name: e.name,
    status: e.status,
    hasFrontmatter: e.hasFrontmatter !== false,
    conflicted: e.conflicted === true,
    extraDirs: e.extraDirs || [],
    note: e.note || '',
  }))

  // 兼容：若按 dshHome 目标已全部幂等跳过，也确保 selectable.skills 包含未选过滤用的候选名（回退 agentsHome）
  if (skills.length === 0 && existsSync(skillsDir)) {
    const fallback = await analyzeSkills(skillsDir, { agentsHome })
    for (const e of fallback) {
      if (e.status === 'ok' && !skills.includes(e.name)) skills.push(e.name)
    }
  }

  return {
    mcp,
    skills,
    tools,
    mcpDetails,
    skillsDetails,
    toolsDetails,
  }
}

/** 构造完整状态快照（/codex2dsh/status 使用） */
export async function buildStatusPayload({ codexHome, dshHome, agentsHome, ledgerDir, ctx, standalone = false }) {
  const ch = resolveCodexHome(codexHome)
  const dh = resolveDshHome(dshHome)
  const ah = resolveAgentsHome(agentsHome)
  const { items, warnings, sessionStats, realPath } = scanCodexHome(ch)
  const ledgerState = readLedgerSafe(ledgerDir)
  const ledger = ledgerState.entries
  const byTool = {}
  for (const e of ledger) byTool[e.tool] = (byTool[e.tool] ?? 0) + 1
  const selectable = await buildSelectable(ch, dh, ah)
  const profiles = scanProfileMcpMerge(dh)
  const memInfo = analyzeMemory(ch)
  const sessions = scanSessions(ch)
  const mnemonRoot = resolveMnemonRoot()
  const mnemonDetected = existsSync(mnemonRoot)
  const chatImportDetected = Boolean(findImportCodex(ctx)) ||
    profiles.some((p) => existsSync(join(dh, 'profiles', p.profile, 'node_modules', 'dsh-chat-import')))

  return {
    ok: true,
    version: PKG_VERSION,
    standalone,
    codexHome: ch,
    codexRealPath: realPath !== ch ? realPath : null,
    dshHome: dh,
    agentsHome: ah,
    dshSkillsDir: resolveDshSkillsDir(dh),
    mirrorPath: resolveMcpMirrorPath(undefined, dh),
    mirrorExists: existsSync(resolveMcpMirrorPath(undefined, dh)),
    profiles: profiles.map((p) => ({
      name: p.profile,
      merged: p.merged,
      mergeMode: p.mergeMode,
      localMcpBundles: p.localMcpBundles,
    })),
    mnemonRoot,
    mnemonDetected,
    chatImportDetected,
    hostSessionService: Boolean(ctx && typeof ctx.get === 'function' && ctx.get('sessionPersistence')),
    memoryStats: {
      enabled: memInfo.enabled,
      fileCount: memInfo.files.length,
      sqliteCount: memInfo.sqliteFiles.length,
    },
    sessionStats: {
      ...sessionStats,
      ...sessions,
    },
    assets: items,
    warnings: ledgerState.corrupted ? [...warnings, `迁移台账损坏：${ledgerState.error}`] : warnings,
    ledgerCount: ledger.length,
    byTool,
    secrets: items.filter((i) => i.kind === 'secret'),
    selectable,
  }
}

/**
 * 注册面板路由（支持返回统一 disposer，供 Cordis effect 在卸载/HMR 时清理）。
 */
export function registerPanelRoutes(ctx, ws, ledgerDir, options = {}) {
  const standalone = options.standalone === true
  const defaultCodexHome = options.defaultCodexHome || undefined
  const defaultDshHome = options.defaultDshHome || undefined
  const disposers = []

  const add = (route) => {
    const d = ws.register(route)
    if (typeof d === 'function') disposers.push(d)
  }

  // 1) 状态总览（支持 ?codexHome=...&dshHome=... 覆盖）
  add({
    kind: 'exact',
    path: '/codex2dsh/status',
    handler: async (req, res) => {
      try {
        const q = parseQuery(req)
        const payload = await buildStatusPayload({
          codexHome: q.codexHome || defaultCodexHome,
          dshHome: q.dshHome || defaultDshHome,
          agentsHome: q.agentsHome || undefined,
          ledgerDir,
          ctx,
          standalone,
        })
        json(res, 200, payload)
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  // 2) 全资产预览（零副作用）
  add({
    kind: 'exact',
    path: '/codex2dsh/preview',
    handler: async (req, res) => {
      try {
        const body = await parseBody(req)
        const report = await previewAll({ codexHome: defaultCodexHome, ...body }, { ledgerDir })
        json(res, 200, report)
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  // 3) 统一迁移动作
  add({
    kind: 'exact',
    path: '/codex2dsh/migrate',
    handler: async (req, res) => {
      try {
        const body = await parseBody(req)
        const action = typeof body.action === 'string' ? body.action : ''
        if (!action) {
          json(res, 400, { ok: false, error: '缺少必填参数 action' })
          return
        }
        const mergedBody = {
          ...(defaultCodexHome ? { codexHome: defaultCodexHome } : {}),
          ...(defaultDshHome ? { dshHome: defaultDshHome } : {}),
          ...body,
        }
        const report = await runPanelAction(action, mergedBody, { ledgerDir, ctx })
        json(res, 200, report)
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  // 4) 安装 MCP 为 DSH 0.3 独立 local-bundle（防设置页保存覆写 cordis.patch.yml）
  add({
    kind: 'exact',
    path: '/codex2dsh/install-mcp-bundle',
    handler: async (req, res) => {
      const startedAt = Date.now()
      try {
        const body = await parseBody(req)
        const codexHome = resolveCodexHome(body.codexHome || defaultCodexHome)
        const dshHome = resolveDshHome(body.dshHome || defaultDshHome)
        const profile = typeof body.profile === 'string' && body.profile ? body.profile : 'desktop'
        const bundleName = typeof body.bundleName === 'string' && body.bundleName ? body.bundleName : 'codex2dsh-mcp'

        let mirrorContent = typeof body.yamlContent === 'string' && body.yamlContent.trim() ? body.yamlContent : null
        if (!mirrorContent) {
          // 优先使用勾选条件实时渲染，否则回退读取已生成的 mirror 文件
          const configPath = join(codexHome, 'config.toml')
          if (existsSync(configPath)) {
            const previewRep = await runMcpMigration({
              codexHome,
              dshHome,
              apply: body.apply === true,
              force: true,
              maskSecrets: body.maskSecrets === true,
              include: body.include,
              exclude: body.exclude,
              migrateTools: body.migrateTools !== false,
              excludeRuntime: body.excludeRuntime !== false,
            }, { ledgerDir })
            if (!previewRep.ok) {
              json(res, 200, { ...previewRep, action: 'install-mcp-bundle', durationMs: Date.now() - startedAt })
              return
            }
            mirrorContent = previewRep.yamlPreview || renderMcpPlan({ plan: [], source: configPath })
          } else {
            const mp = resolveMcpMirrorPath(body.mirrorPath, dshHome)
            if (existsSync(mp)) mirrorContent = readFileSync(mp, 'utf8')
          }
        }
        if (!mirrorContent) {
          json(res, 200, makeReport({
            ok: false,
            error: '未找到可安装的 MCP 配置内容，请先生成或预览 MCP 镜像',
            warnings: ['未找到 config.toml 或 mcp-mirror.cordis.yml'],
          }))
          return
        }
        const report = installMcpLocalBundle({
          dshHome,
          profile,
          bundleName,
          mirrorContent,
          dryRun: body.apply !== true,
          force: body.force !== false,
          ledgerDir,
        })
        json(res, 200, { ...report, action: 'install-mcp-bundle', durationMs: Date.now() - startedAt, timestamp: new Date().toISOString() })
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  // 5) 标题回填（宿主内走 sessionPersistence；独立模式自动只读扫描）
  add({
    kind: 'exact',
    path: '/codex2dsh/backfill-titles',
    handler: async (req, res) => {
      const startedAt = Date.now()
      try {
        const body = await parseBody(req)
        const codexHome = resolveCodexHome(body.codexHome || defaultCodexHome)
        const dshHome = resolveDshHome(body.dshHome || defaultDshHome)
        const hasHostSp = Boolean(ctx && typeof ctx.get === 'function' && ctx.get('sessionPersistence'))
        if (!hasHostSp && body.apply !== true) {
          const scan = await scanTitleBackfillStandalone(codexHome, join(dshHome, 'sessions'))
          const items = scan.planned.slice(0, 60).map((p) => ({
            kind: 'session',
            name: p.sessionId,
            status: 'previewed',
            note: `将补标题（${p.source}）：${p.title}`,
          }))
          const report = makeReport({
            items,
            previewed: true,
            warnings: [
              `已扫描 ${scan.total} 个 DSH 会话：待补标题 ${scan.planned.length} 个，已有标题 ${scan.already} 个，无来源 ${scan.unavailable} 个`,
              ...(scan.planned.length > 0 ? ['提示：写入标题需在 DSH 宿主内的「设置 → Codex 迁移」面板或调用 codex2dsh_fix_titles 工具执行'] : []),
            ],
            ledgerPath: ledgerDir,
          })
          json(res, 200, { ...report, action: 'backfill-titles', durationMs: Date.now() - startedAt, timestamp: new Date().toISOString() })
          return
        }
        const report = await planTitleBackfill(ctx, {
          codexHome,
          sessionIds: Array.isArray(body.sessionIds) ? body.sessionIds : null,
          dryRun: body.apply !== true,
          ledgerDir,
        })
        json(res, 200, { ...report, action: 'backfill-titles', durationMs: Date.now() - startedAt, timestamp: new Date().toISOString() })
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  // 6) 坏标题帧检查/修复
  add({
    kind: 'exact',
    path: '/codex2dsh/repair-titles',
    handler: async (req, res) => {
      const startedAt = Date.now()
      try {
        const body = await parseBody(req)
        const dshHome = resolveDshHome(body.dshHome || defaultDshHome)
        const hasHost = Boolean(ctx && typeof ctx.get === 'function' && ctx.get('sessionPersistence'))
        // 宿主内运行禁止直接截断日志文件（避免并发写冲突）
        const dryRun = hasHost ? true : body.apply !== true
        const result = await repairBadTitleFrames(join(dshHome, 'sessions'), { dryRun })
        const items = result.repaired.map((r) => ({
          kind: 'session',
          name: r.sessionId,
          status: dryRun ? 'previewed' : 'migrated',
          target: r.path,
          note: dryRun ? `发现末帧坏标题（将截断到 ${r.truncateTo} B）` : `已截断修复坏标题帧（${r.truncateTo} B）`,
        }))
        const warnings = []
        if (result.repaired.length === 0) {
          warnings.push(`已扫描 ${result.scanned} 个会话日志，未发现损坏的 session/title 帧`)
        } else if (hasHost && body.apply === true) {
          warnings.push(`发现 ${result.repaired.length} 个坏标题会话；为避免与运行中的 DSH 并发冲突，请先退出 DSH，再在终端执行 codex2dsh repair-titles --apply`)
        } else if (!dryRun) {
          warnings.push(`已修复 ${result.repaired.length} 个坏标题会话；请重启 DSH 后重新执行「修复标题」`)
        }
        const report = makeReport({ items, warnings, previewed: dryRun, ledgerPath: ledgerDir })
        json(res, 200, { ...report, action: 'repair-titles', durationMs: Date.now() - startedAt, timestamp: new Date().toISOString() })
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  // 7) 工作区归组
  add({
    kind: 'exact',
    path: '/codex2dsh/regroup',
    handler: async (req, res) => {
      const startedAt = Date.now()
      try {
        const body = await parseBody(req)
        const codexHome = resolveCodexHome(body.codexHome || defaultCodexHome)
        const dshHome = resolveDshHome(body.dshHome || defaultDshHome)
        const regroupDir = typeof body.regroupDir === 'string' && body.regroupDir ? body.regroupDir : undefined
        const hasHostSp = Boolean(ctx && typeof ctx.get === 'function' && ctx.get('sessionPersistence'))

        if (!hasHostSp && standalone) {
          const dryRun = body.apply !== true
          const r = await scanRegroupStandalone(codexHome, join(dshHome, 'sessions'), { dryRun, regroupDir })
          const rows = dryRun ? r.planned : r.applied
          const items = rows.map((x) => ({
            kind: 'session',
            name: x.sessionId,
            status: dryRun ? 'previewed' : 'migrated',
            note: `${x.oldCwd} → ${x.newCwd}`,
          }))
          const warnings = [...(r.warnings || [])]
          if (rows.length === 0 && warnings.length === 0) {
            warnings.push(`已扫描 ${r.scanned} 个会话，无需归组的非工作区会话`)
          } else if (!dryRun && rows.length > 0) {
            warnings.push(`已归组 ${rows.length} 个非工作区会话到 ${r.regroupDir}；请重启 DSH 让分组生效`)
          }
          const report = makeReport({
            ok: !(r.warnings && r.warnings.length > 0 && rows.length === 0 && !dryRun),
            items,
            warnings,
            previewed: dryRun,
            ledgerPath: ledgerDir,
          })
          json(res, 200, { ...report, action: 'regroup', regroupDir: r.regroupDir, durationMs: Date.now() - startedAt, timestamp: new Date().toISOString() })
          return
        }

        const report = await planRegroup(ctx, {
          codexHome,
          regroupDir,
          dryRun: body.apply !== true,
          ledgerDir,
        })
        json(res, 200, { ...report, action: 'regroup', durationMs: Date.now() - startedAt, timestamp: new Date().toISOString() })
      } catch (err) {
        json(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  })

  return () => {
    for (const d of disposers) {
      try { d() } catch { /* ignore */ }
    }
  }
}
