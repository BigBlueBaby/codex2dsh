#!/usr/bin/env node
// bin/codex2dsh.mjs —— codex2dsh CLI（v1.0.0：修正 --key value、彩色可读输出、--json 模式与 `codex2dsh ui`）
//
// 兼容：
//   - 所有带值参数同时支持 `--key=value` 与 `--key value` 空格写法；
//   - 终端交互（TTY）默认输出彩色可读摘要（含进度/警告/报错/下一步）；
//   - 管道重定向或传 `--json` 时输出纯净 JSON，完全兼容自动化脚本。

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  resolveAgentsHome,
  resolveCodexHome,
  resolveDshHome,
  resolveDshSkillsDir,
  resolveLedgerDir,
  resolveMcpMirrorPath,
} from '../lib/paths.mjs'
import { scanCodexHome } from '../lib/scan.mjs'
import { readLedgerSafe } from '../lib/ledger.mjs'
import { makeReport } from '../lib/report.mjs'
import { installMcpLocalBundle, runMcpMigration } from '../lib/mcp.mjs'
import { planSkillsMigration, migrateSkills } from '../lib/skills.mjs'
import { planInstructionsMigration, migrateInstructions } from '../lib/instructions.mjs'
import { planMemoryMigration, migrateMemory, importMemoryToMnemon } from '../lib/memory.mjs'
import { buildConfigSuggestions } from '../lib/settings.mjs'
import { runDoctor } from '../lib/doctor.mjs'
import { planSessionsMigration } from '../lib/delegate.mjs'
import { repairBadTitleFrames, scanTitleBackfillStandalone } from '../lib/title.mjs'
import { scanRegroupStandalone } from '../lib/regroup.mjs'
import { commandResolvable, verifyMigration } from '../lib/verify.mjs'
import { startStandaloneUiServer } from '../lib/standalone-ui.mjs'

const cliHere = dirname(fileURLToPath(import.meta.url))
let PKG_VERSION = '1.1.0'
try {
  PKG_VERSION = JSON.parse(readFileSync(join(cliHere, '..', 'package.json'), 'utf8')).version || PKG_VERSION
} catch { /* ignore */ }

const HELP = `codex2dsh v${PKG_VERSION} —— Codex → DeepSeek Harness（DSH）全面迁移工具

用法:
  codex2dsh ui [--port 3456] [--no-open] 启动本地 DSH 风格可视化迁移工作台（自动打开浏览器）
  codex2dsh install [--profile NAME]     自动探测 DSH profile 并一键安装 codex2dsh 插件
  codex2dsh preview                      只读预览全部可迁移资产（含 .jsonl.zst 与 Junction 感知）
  codex2dsh mcp [--apply] [--out PATH]   MCP 镜像（支持 HTTP/stdio/多行 args/bearer_token_env_var）
  codex2dsh mcp-bundle [--profile desktop] [--apply]
                                         安装 MCP 为 DSH 0.3 独立 local-bundle（防设置页覆写）
  codex2dsh skills [--apply] [--target dsh|agents] [--agents-home DIR] [--fix-frontmatter] [--force]
  codex2dsh instructions [--apply] [--dsh-home DIR] [--force]
  codex2dsh memory [--apply] [--out DIR] [--force]
  codex2dsh memory-import [--apply] [--mnemon-root DIR] [--force]
                                         导入迁移的 Codex 记忆到 dsh-mnemon（默认预览，--apply 落盘）
  codex2dsh config [--apply] [--out PATH] [--force]
  codex2dsh sessions [--preview]         统计（含 .jsonl.zst）与委托指引
  codex2dsh titles [--dsh-home PATH]     只读预览已导入会话缺标题清单
  codex2dsh repair-titles [--apply]      修复坏标题事件（需在 DSH 外执行，默认 dry-run）
  codex2dsh regroup [--apply] [--dir PATH]  非工作区会话统一归组（默认 dry-run，执行后重启 DSH）
  codex2dsh doctor                       迁移前后健康体检
  codex2dsh verify                       迁移可调用性验证（MCP 挂载/工具可执行/AGENTS 引用/重复插件）
  codex2dsh ledger                       打印迁移台账

选择性迁移（mcp / skills）:
  --include a,b         只迁移这些项（精确名）
  --exclude a,b         排除这些项（支持 * 前缀通配，如 ccpanes-*, kingbase-*）

mcp 专属:
  --mask-secrets        敏感值替换为 ****（默认原样迁移）
  --no-tools            不随迁本地工具目录（默认随迁并重写路径）
  --tools-target DIR    工具迁移目标根（默认 $DSH_HOME/codex2dsh/tools）
  --install-bundle      apply 时同步安装为独立 local-bundle（配合 --profile）

全局参数:
  --codex-home PATH     指定 Codex 配置根（默认 ~/.codex 或 $CODEX_HOME）
  --dsh-home PATH       指定 DSH 数据根（默认 ~/.dsh 或 $DSH_HOME）
  --force               目标冲突时覆盖
  --json                强制输出纯 JSON（管道重定向时自动输出 JSON）
`

// 明确无值的布尔标志，避免 `--apply preview` 误把位置参数当成标志值
const BOOLEAN_FLAGS = new Set([
  'apply', 'force', 'preview', 'json', 'help', 'mask-secrets', 'no-tools',
  'fix-frontmatter', 'install-bundle', 'stage-zst', 'include-disabled', 'include-runtime',
  'no-open', 'dry-run', 'version',
])

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
}

function color(c, s) {
  return process.stdout.isTTY ? `${ANSI[c]}${s}${ANSI.reset}` : String(s)
}

function fail(msg) {
  console.error(`${color('red', '✖ [codex2dsh]')} ${msg}`)
  process.exitCode = 1
}

function ok(msg) {
  console.log(`${color('cyan', 'ℹ [codex2dsh]')} ${msg}`)
}

/** 解析逗号分隔列表参数：--include a,b → ['a','b'] */
export function splitList(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  return value.split(',').map((s) => s.trim()).filter(Boolean)
}

/** 参数解析：同时支持 `--key=value` 与 `--key value`，布尔旗标不吞后续位置参数 */
export function parseArgs(argv) {
  const out = { flags: {}, positional: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 0) {
        out.flags[a.slice(2, eq)] = a.slice(eq + 1)
      } else {
        const key = a.slice(2)
        if (!BOOLEAN_FLAGS.has(key) && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
          out.flags[key] = argv[++i]
        } else {
          out.flags[key] = true
        }
      }
    } else if (a === '-h') {
      out.flags.help = true
    } else {
      out.positional.push(a)
    }
  }
  return out
}

/** 根据是否为 TTY / --json 决定漂亮可读输出或纯 JSON */
function printOutput(title, payload, asJson) {
  if (asJson || !process.stdout.isTTY) {
    console.log(JSON.stringify(payload, null, 2))
    if (payload && payload.ok === false) process.exitCode = 1
    return
  }

  const okFlag = payload?.ok !== false
  const icon = okFlag ? color('green', '✔') : color('red', '✖')
  const sum = payload?.summary
  console.log(`\n${icon} ${color('bold', title)}${payload?.previewed ? color('blue', '  [预览模式 · 零写入]') : ''}`)
  if (sum) {
    console.log(
      color('dim', `  迁移/生成 ${sum.migrated ?? 0} · 跳过 ${sum.skipped ?? 0} · 无效 ${sum.invalid ?? 0} · 警告 ${sum.warnings ?? 0}`),
    )
  }
  if (payload?.error) {
    console.log(`  ${color('red', '错误：' + payload.error)}`)
  }
  if (Array.isArray(payload?.items) && payload.items.length > 0) {
    console.log('')
    for (const it of payload.items) {
      const st = it.status === 'migrated' || it.status === 'generated' || it.status === 'delegated'
        ? color('green', `[${it.status}]`)
        : it.status === 'invalid'
          ? color('red', `[${it.status}]`)
          : it.status === 'previewed'
            ? color('blue', `[${it.status}]`)
            : color('dim', `[${it.status}]`)
      console.log(`  ${st} ${color('bold', it.name)} ${it.note ? color('dim', '— ' + it.note) : ''}`)
    }
  }
  if (Array.isArray(payload?.warnings) && payload.warnings.length > 0) {
    console.log('')
    for (const w of payload.warnings) {
      console.log(`  ${color('yellow', '⚠')} ${w}`)
    }
  }
  if (Array.isArray(payload?.nextSteps) && payload.nextSteps.length > 0) {
    console.log('')
    for (const step of payload.nextSteps) {
      console.log(`  ${color('cyan', '→')} ${step}`)
    }
  }
  console.log('')
  if (!okFlag) process.exitCode = 1
}

/** 探测本机 DSH profile 名称（优先 desktop → web → 首个目录） */
export function detectDshProfiles(dshHome) {
  const dir = join(dshHome, 'profiles')
  if (!existsSync(dir)) return []
  try {
    const names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    const rank = (n) => (n === 'desktop' ? 0 : n === 'web' ? 1 : 2)
    return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  } catch {
    return []
  }
}

/** 跨平台安全打开浏览器（失败静默降级，不阻断服务） */
function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    }
  } catch { /* ignore */ }
}

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2))
  const cmd = positional[0]
  if (flags.version || cmd === '-v' || cmd === '--version') {
    console.log(PKG_VERSION)
    return
  }
  if (flags.help || cmd === 'help' || !cmd) {
    console.log(HELP)
    return
  }
  const asJson = flags.json === true
  const codexHome = typeof flags['codex-home'] === 'string' ? flags['codex-home'] : resolveCodexHome()
  const dshHome = typeof flags['dsh-home'] === 'string' ? flags['dsh-home'] : resolveDshHome()
  const ledgerDir = resolveLedgerDir(typeof flags['dsh-home'] === 'string' ? dshHome : undefined)
  const agentsHome = typeof flags['agents-home'] === 'string' ? flags['agents-home'] : resolveAgentsHome()
  const apply = flags.apply === true

  switch (cmd) {
    case 'install': {
      const profiles = detectDshProfiles(dshHome)
      const targetProfile = typeof flags.profile === 'string' ? flags.profile : (profiles[0] || 'desktop')
      const hasDsh = commandResolvable('dsh')
      const installArgs = ['plugin', '--profile', targetProfile, 'add', 'codex2dsh']
      if (flags['dry-run'] === true || flags.preview === true) {
        printOutput('安装 codex2dsh 插件（预览）', makeReport({
          previewed: true,
          items: [{ kind: 'config', name: `profile:${targetProfile}`, status: 'previewed', note: `将执行：dsh ${installArgs.join(' ')}` }],
          warnings: hasDsh ? [] : ['当前 PATH 未检测到 dsh CLI，可执行 npx codex2dsh ui 直接使用本地独立工作台'],
        }), asJson)
        return
      }
      if (!hasDsh) {
        printOutput('安装 codex2dsh 插件', makeReport({
          ok: false,
          error: '当前系统 PATH 中未检测到 `dsh` CLI',
          warnings: [
            '如果你只安装了 DSH 桌面端但未安装 CLI，可直接运行 `npx codex2dsh ui` 打开同款可视化迁移工作台，或在 DSH 设置 → 插件市场搜索安装 `codex2dsh`',
          ],
          nextSteps: ['立即体验可视化工作台：npx codex2dsh ui'],
        }), asJson)
        return
      }
      ok(`检测到 DSH profile：${targetProfile}（共发现：${profiles.join(', ') || '默认 desktop'}）`)
      ok(`正在执行：dsh ${installArgs.join(' ')}`)
      const res = spawnSync('dsh', installArgs, { stdio: 'inherit', shell: process.platform === 'win32' })
      if (res.status !== 0) {
        return fail(`dsh plugin 安装退出码 ${res.status}；你也可以直接运行 \`npx codex2dsh ui\` 使用本地独立工作台`)
      }
      console.log(`\n${color('green', '✔')} ${color('bold', `codex2dsh 已安装到 DSH profile「${targetProfile}」`)}`)
      console.log(`  下一步：重启 DSH 后，打开 ${color('cyan', '设置 → Codex 迁移')} 即可开始可视化迁移。\n`)
      return
    }

    case 'ui': {
      const port = flags.port ? Number(flags.port) : 3456
      const inst = await startStandaloneUiServer({
        port: Number.isFinite(port) ? port : 3456,
        codexHome,
        dshHome,
        ledgerDir,
      })
      console.log(`\n${color('green', '✔')} ${color('bold', `codex2dsh v${PKG_VERSION} 本地可视化迁移工作台已启动`)}`)
      console.log(`  访问地址：${color('cyan', inst.url)}`)
      console.log(`  源目录  ：${codexHome}`)
      console.log(`  目标目录：${dshHome}`)
      console.log(color('dim', '  按 Ctrl+C 停止服务\n'))
      if (flags['no-open'] !== true && process.stdout.isTTY) {
        openBrowser(inst.url)
      }
      return
    }

    case 'preview': {
      const { items, warnings, sessionStats, realPath } = scanCodexHome(codexHome)
      const rep = makeReport({ items, warnings, previewed: true, ledgerPath: ledgerDir })
      rep.sessionStats = sessionStats
      if (realPath && realPath !== codexHome) rep.realPath = realPath
      printOutput(`Codex 资产扫描（${codexHome}）`, rep, asJson)
      return
    }

    case 'mcp': {
      const report = await runMcpMigration({
        codexHome,
        dshHome,
        outPath: typeof flags.out === 'string' ? flags.out : undefined,
        apply,
        force: flags.force === true,
        maskSecrets: flags['mask-secrets'] === true,
        include: splitList(flags.include),
        exclude: splitList(flags.exclude),
        migrateTools: flags['no-tools'] !== true,
        toolsTarget: typeof flags['tools-target'] === 'string' ? flags['tools-target'] : undefined,
        excludeRuntime: flags['include-runtime'] !== true,
        excludeDisabled: flags['include-disabled'] !== true,
        installBundle: flags['install-bundle'] === true,
        profile: typeof flags.profile === 'string' ? flags.profile : 'desktop',
        bundleName: typeof flags['bundle-name'] === 'string' ? flags['bundle-name'] : 'codex2dsh-mcp',
      }, { ledgerDir })
      printOutput('MCP 镜像迁移', report, asJson)
      return
    }

    case 'mcp-bundle': {
      const profile = typeof flags.profile === 'string' ? flags.profile : 'desktop'
      const bundleName = typeof flags['bundle-name'] === 'string' ? flags['bundle-name'] : 'codex2dsh-mcp'
      const mirrorPath = resolveMcpMirrorPath(typeof flags.out === 'string' ? flags.out : undefined, dshHome)
      let mirrorContent
      if (existsSync(mirrorPath)) {
        mirrorContent = readFileSync(mirrorPath, 'utf8')
      } else {
        const preview = await runMcpMigration({
          codexHome,
          dshHome,
          apply: false,
          maskSecrets: flags['mask-secrets'] === true,
          include: splitList(flags.include),
          exclude: splitList(flags.exclude),
          migrateTools: flags['no-tools'] !== true,
        }, { ledgerDir })
        if (!preview.ok) {
          printOutput('安装 MCP Local Bundle', preview, asJson)
          return
        }
        mirrorContent = preview.yamlPreview
      }
      const report = installMcpLocalBundle({
        dshHome,
        profile,
        bundleName,
        mirrorContent,
        dryRun: !apply,
        force: flags.force !== false,
        ledgerDir,
      })
      printOutput(`安装 MCP Local Bundle（profile=${profile}）`, report, asJson)
      return
    }

    case 'skills': {
      const skillsDir = join(codexHome, 'skills')
      if (!existsSync(skillsDir)) return fail(`未找到技能目录 ${skillsDir}`)
      const skillsTargetDir = flags.target === 'dsh' ? resolveDshSkillsDir(dshHome) : undefined
      const sel = { include: splitList(flags.include), exclude: splitList(flags.exclude) }
      const report = apply
        ? await migrateSkills(skillsDir, agentsHome, {
            skillsTargetDir,
            fixFrontmatter: flags['fix-frontmatter'] === true,
            force: flags.force === true,
            ledgerDir,
            ...sel,
          })
        : await planSkillsMigration(skillsDir, {
            agentsHome,
            skillsTargetDir,
            fixFrontmatter: flags['fix-frontmatter'] === true,
            ...sel,
          })
      printOutput('技能迁移', report, asJson)
      return
    }

    case 'instructions': {
      const report = apply
        ? await migrateInstructions(codexHome, dshHome, { force: flags.force === true, ledgerDir })
        : await planInstructionsMigration(codexHome, { dshHome })
      printOutput('全局指令迁移', report, asJson)
      return
    }

    case 'memory': {
      const outDir = typeof flags.out === 'string' ? flags.out : join(dshHome, 'memories', 'codex')
      const report = apply
        ? await migrateMemory(codexHome, outDir, { force: flags.force === true, ledgerDir })
        : await planMemoryMigration(codexHome)
      printOutput('记忆资产迁移', report, asJson)
      return
    }

    case 'memory-import': {
      const mnemonRoot = typeof flags['mnemon-root'] === 'string' ? flags['mnemon-root'] : undefined
      const report = await importMemoryToMnemon({
        codexHome,
        dshHome,
        mnemonRoot,
        dryRun: flags.preview === true,
        force: flags.force === true,
        ledgerDir,
      })
      printOutput('记忆导入 dsh-mnemon', report, asJson)
      return
    }

    case 'config': {
      const { report, suggestions, yamlText } = await buildConfigSuggestions(codexHome, {
        apply,
        outPath: typeof flags.out === 'string' ? flags.out : undefined,
        force: flags.force === true,
        dshHome,
        ledgerDir,
      })
      const payload = { ...report, ...(suggestions ? { suggestions } : {}), ...(yamlText && !apply ? { yamlPreview: yamlText } : {}) }
      printOutput('模型与配置建议', payload, asJson)
      return
    }

    case 'sessions': {
      const report = await planSessionsMigration(codexHome, null, {
        preview: flags.preview === true,
        stageZst: flags['stage-zst'] === true,
        dshHome,
        ledgerDir,
      })
      printOutput('会话迁移检测', report, asJson)
      if (!asJson && process.stdout.isTTY && report.items.some((i) => i.name === 'delegation' && i.status === 'skipped')) {
        ok('提示：正式委托导入请在 DSH 会话内调用 migrate_codex_sessions（需已安装 dsh-chat-import）')
      }
      return
    }

    case 'titles': {
      const plan = await scanTitleBackfillStandalone(codexHome, join(dshHome, 'sessions'))
      console.log(JSON.stringify(plan, null, 2))
      if (!asJson && process.stdout.isTTY && plan.planned.length > 0) {
        ok(`提示：${plan.planned.length} 个会话将补标题；实际写盘请在 DSH 面板「Codex 迁移 → 会话与配置 → 修复标题」或调用 codex2dsh_fix_titles 工具`)
      }
      return
    }

    case 'repair-titles': {
      const result = await repairBadTitleFrames(join(dshHome, 'sessions'), { dryRun: !apply })
      console.log(JSON.stringify(result, null, 2))
      if (!asJson && process.stdout.isTTY && result.repaired.length > 0) {
        ok(result.dryRun
          ? `提示：发现 ${result.repaired.length} 个坏标题会话；确认后加 --apply 执行`
          : `提示：已修复 ${result.repaired.length} 个会话；请重启 DSH 后重新回填标题`)
      }
      return
    }

    case 'regroup': {
      const result = await scanRegroupStandalone(codexHome, join(dshHome, 'sessions'), {
        dryRun: !apply,
        regroupDir: typeof flags.dir === 'string' ? flags.dir : undefined,
      })
      console.log(JSON.stringify(result, null, 2))
      if (!asJson && process.stdout.isTTY) {
        if (result.dryRun && result.planned.length > 0) {
          ok(`提示：${result.planned.length} 个非工作区会话将归组到 ${result.regroupDir}；确认后加 --apply 执行`)
        } else if (!result.dryRun && result.applied.length > 0) {
          ok(`提示：已归组 ${result.applied.length} 个会话到 ${result.regroupDir}；请重启 DSH 让工作区分组生效`)
        }
      }
      return
    }

    case 'doctor': {
      const report = await runDoctor(codexHome, { ledgerDir, dshHome, agentsHome })
      printOutput('迁移健康体检', report, asJson)
      return
    }

    case 'verify': {
      const report = await verifyMigration(codexHome, dshHome, { ledgerDir })
      printOutput('迁移可调用性验证', report, asJson)
      return
    }

    case 'ledger': {
      const { entries, corrupted, error } = readLedgerSafe(ledgerDir)
      const payload = {
        ok: !corrupted,
        entries: entries.slice(-30),
        total: entries.length,
        ledgerPath: join(ledgerDir, 'ledger.json'),
        ...(corrupted ? { error: `台账损坏：${error}` } : {}),
      }
      console.log(JSON.stringify(payload, null, 2))
      return
    }

    default:
      return fail(`未知命令：${cmd}\n\n${HELP}`)
  }
}

// 仅作为主脚本直接执行时运行（允许单测 import parseArgs）
if (process.argv[1] && (process.argv[1].endsWith('codex2dsh.mjs') || process.argv[1].endsWith('codex2dsh'))) {
  main().catch((err) => fail(String((err && err.message) || err)))
}
