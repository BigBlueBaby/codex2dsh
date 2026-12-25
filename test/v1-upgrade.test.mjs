// test/v1-upgrade.test.mjs —— v1.0.0 大版本升级专项与回归测试（PR #3 / Issue #2 / Codex 0.179 / DSH 0.3）

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { parseCodexConfig } from '../lib/config.mjs'
import { buildMcpPlan, installMcpLocalBundle, renderMcpPlan, runMcpMigration } from '../lib/mcp.mjs'
import { migrateSkills } from '../lib/skills.mjs'
import { adaptCodexReferences, planInstructionsMigration } from '../lib/instructions.mjs'
import { analyzeMemory, importMemoryToMnemon } from '../lib/memory.mjs'
import { scanCodexHome } from '../lib/scan.mjs'
import { scanSessions, stageZstSessions } from '../lib/delegate.mjs'
import { firstUserQuestionFromRollout, planTitleBackfill, scanTitleBackfillStandalone } from '../lib/title.mjs'
import { scanRegroupStandalone } from '../lib/regroup.mjs'
import { scanProfileMcpMerge, verifyMigration } from '../lib/verify.mjs'
import { registerCommands } from '../lib/command.mjs'
import { startStandaloneUiServer } from '../lib/standalone-ui.mjs'
import { detectDshProfiles, parseArgs } from '../bin/codex2dsh.mjs'

test('PR#3 回归：enabled/url/bearer_token_env_var/http_headers/env_http_headers/多行args 与乱序子节', () => {
  const toml = `
[mcp_servers.out-of-order.env]
API_REGION = "cn-north"

[mcp_servers.out-of-order]
command = "node"
args = [
  "server.js",
  "--tags", "a,b",
]
env = { EXTRA = "x,y", MODE = "prod" }
env_vars = ["FIGMA_API_KEY"]
cwd = "D:\\\\work\\\\demo"
tool_timeout_sec = 90

[mcp_servers.remote-http]
enabled = true
url = 'https://example.test/mcp'
bearer_token_env_var = 'EXAMPLE_TOKEN'
http_headers = { "X-Client" = "codex,v1" }
env_http_headers = { "X-Org" = "ORG_ID" }

[mcp_servers.disabled-one]
enabled = false
command = 'node'
`
  const { config, partial } = parseCodexConfig(toml)
  assert.deepEqual(partial, [], `不应产生部分解析：${partial.join(', ')}`)
  assert.equal(config.mcpServers['remote-http'].url, 'https://example.test/mcp')
  assert.equal(config.mcpServers['remote-http'].bearerTokenEnvVar, 'EXAMPLE_TOKEN')
  assert.equal(config.mcpServers['remote-http'].httpHeaders['X-Client'], 'codex,v1')
  assert.equal(config.mcpServers['remote-http'].envHttpHeaders['X-Org'], 'ORG_ID')
  assert.equal(config.mcpServers['disabled-one'].enabled, false)
  assert.deepEqual(config.mcpServers['out-of-order'].args, ['server.js', '--tags', 'a,b'])
  assert.equal(config.mcpServers['out-of-order'].env.API_REGION, 'cn-north')
  assert.equal(config.mcpServers['out-of-order'].env.EXTRA, 'x,y')
  assert.equal(config.mcpServers['out-of-order'].cwd, 'D:\\work\\demo')

  const { plan, excluded, excludedReasons } = buildMcpPlan(config, { excludeRuntime: false })
  assert.ok(excluded.includes('disabled-one'))
  assert.equal(excludedReasons['disabled-one'], 'disabled')

  const yml = renderMcpPlan({ plan })
  assert.ok(yml.includes('transport: streamable-http'))
  assert.ok(yml.includes('url: https://example.test/mcp'))
  assert.ok(yml.includes("Authorization: !!js \"`Bearer ${process.env.EXAMPLE_TOKEN || ''}`\""))
  assert.ok(yml.includes("X-Org: !!js \"process.env.ORG_ID || ''\""))
  assert.ok(yml.includes("FIGMA_API_KEY: !!js \"process.env.FIGMA_API_KEY || ''\""))
  assert.ok(yml.includes('toolCallTimeoutMs: 90000'))
  assert.ok(yml.includes('failOnStartupError: false'))
})

test('PR#3 回归：CLI parseArgs 支持 --key value 与 --key=value 且布尔标志不吞位置参数', () => {
  const a = parseArgs(['mcp', '--apply', '--out', 'D:\\out\\mirror.yml', '--include=a,b'])
  assert.equal(a.positional[0], 'mcp')
  assert.equal(a.flags.apply, true)
  assert.equal(a.flags.out, 'D:\\out\\mirror.yml')
  assert.equal(a.flags.include, 'a,b')

  const b = parseArgs(['--apply', 'skills', '--target', 'dsh'])
  assert.equal(b.flags.apply, true)
  assert.equal(b.positional[0], 'skills')
  assert.equal(b.flags.target, 'dsh')

  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-prof-'))
  mkdirSync(join(root, 'profiles', 'custom'), { recursive: true })
  mkdirSync(join(root, 'profiles', 'web'), { recursive: true })
  mkdirSync(join(root, 'profiles', 'desktop'), { recursive: true })
  try {
    assert.deepEqual(detectDshProfiles(root), ['desktop', 'web', 'custom'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Issue#2 回归：include: [] 空选择不再全量迁移，冲突报错带结构化 error 与 yamlPreview', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-i2-'))
  const codexHome = join(root, 'codex')
  const outPath = join(root, 'mirror.yml')
  mkdirSync(codexHome, { recursive: true })
  writeFileSync(join(codexHome, 'config.toml'), '[mcp_servers.a]\ncommand = "npx"\nargs = ["a"]\n', 'utf8')
  try {
    const emptyRes = await runMcpMigration({ codexHome, outPath, include: [], apply: false })
    assert.equal(emptyRes.summary.migrated, 0)
    assert.ok(emptyRes.warnings.some((w) => w.includes('未勾选')))

    writeFileSync(outPath, '# manually edited\n', 'utf8')
    const conflictRes = await runMcpMigration({ codexHome, outPath, apply: true, force: false })
    assert.equal(conflictRes.ok, false)
    assert.ok(conflictRes.error && conflictRes.error.includes('已存在且内容不同'))
    assert.ok(conflictRes.yamlPreview && conflictRes.yamlPreview.includes('serverName: a'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DSH 0.3 Local Bundle 安装与 verifyMigration 识别 local-bundles 挂载', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-lb-'))
  const codexHome = join(root, 'codex')
  const dshHome = join(root, 'dsh')
  const profileDir = join(dshHome, 'profiles', 'desktop')
  mkdirSync(codexHome, { recursive: true })
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
  }, null, 2), 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n', 'utf8')
  const yml = renderMcpPlan({
    plan: [{ name: 'demo-http', type: 'http', url: 'https://example.test/mcp' }],
    source: 'fixture',
  })
  try {
    const res = installMcpLocalBundle({ dshHome, profile: 'desktop', mirrorContent: yml, bundleName: 'codex2dsh-mcp' })
    assert.equal(res.ok, true)
    assert.ok(existsSync(join(profileDir, 'local-bundles', 'codex2dsh-mcp', 'cordis.patch.yml')))
    assert.ok(existsSync(join(profileDir, 'package.json.codex2dsh.bak')))
    const updatedPkg = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
    assert.equal(updatedPkg.dependencies['codex2dsh-mcp'], 'file:local-bundles/codex2dsh-mcp')
    assert.ok(updatedPkg.dsh.profile.bundles.includes('codex2dsh-mcp'))

    const mergeList = scanProfileMcpMerge(dshHome)
    assert.equal(mergeList[0].merged, true)
    assert.equal(mergeList[0].mergeMode, 'local-bundle(codex2dsh-mcp)')

    const v = await verifyMigration(codexHome, dshHome)
    assert.ok(v.items.some((i) => i.name === 'profile desktop' && i.status === 'migrated'))
    assert.ok(!v.warnings.some((w) => w.includes('未合并')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Codex 0.179 .jsonl.zst 会话扫描、增量暂存解压与标题提取', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-zst-'))
  const codexHome = join(root, 'codex')
  const sessDir = join(codexHome, 'sessions', '2026', '12', '25')
  const stagingDir = join(root, 'staging')
  mkdirSync(sessDir, { recursive: true })
  const rolloutJsonl = JSON.stringify({
    type: 'response_item',
    payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '帮我升级 codex2dsh 到 1.0' }] },
  }) + '\n'
  const zstFile = join(sessDir, 'rollout-2026-12-25T10-00-00-abc.jsonl.zst')
  writeFileSync(zstFile, zstdCompressSync(Buffer.from(rolloutJsonl, 'utf8')))
  try {
    const scan = scanCodexHome(codexHome)
    assert.equal(scan.sessionCount, 1)
    assert.equal(scan.sessionStats.zstCount, 1)

    const s = scanSessions(codexHome)
    assert.equal(s.zstCount, 1)
    assert.equal(s.plainCount, 0)

    assert.equal(firstUserQuestionFromRollout(zstFile), '帮我升级 codex2dsh 到 1.0')

    const st1 = stageZstSessions(codexHome, stagingDir)
    assert.equal(st1.staged, 1)
    assert.equal(st1.failed, 0)
    const stagedPath = join(stagingDir, '2026', '12', '25', 'rollout-2026-12-25T10-00-00-abc.jsonl')
    assert.equal(readFileSync(stagedPath, 'utf8'), rolloutJsonl)
    // 幂等二次暂存跳过
    const st2 = stageZstSessions(codexHome, stagingDir)
    assert.equal(st2.staged, 0)
    assert.equal(st2.skipped, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('技能迁移：消歧幂等 + 完整复制 references/assets 二进制资源 + ~/.dsh/skills 目标', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-sk2-'))
  const srcSkills = join(root, 'codex', 'skills')
  const dstSkills = join(root, 'dsh', 'skills')
  mkdirSync(join(srcSkills, 'my-skill', 'references'), { recursive: true })
  mkdirSync(join(srcSkills, 'my-skill', 'assets'), { recursive: true })
  writeFileSync(join(srcSkills, 'my-skill', 'SKILL.md'), '---\nname: my-skill\ndescription: demo\n---\nBody\n', 'utf8')
  writeFileSync(join(srcSkills, 'my-skill', 'references', 'doc.md'), '# Ref\n', 'utf8')
  const binBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff])
  writeFileSync(join(srcSkills, 'my-skill', 'assets', 'icon.png'), binBytes)

  // 制造同名冲突
  mkdirSync(join(dstSkills, 'my-skill'), { recursive: true })
  writeFileSync(join(dstSkills, 'my-skill', 'SKILL.md'), '---\nname: my-skill\n---\nDifferent\n', 'utf8')
  try {
    const r1 = await migrateSkills(srcSkills, null, { skillsTargetDir: dstSkills })
    assert.equal(r1.summary.migrated, 1)
    assert.ok(existsSync(join(dstSkills, 'my-skill-codex', 'references', 'doc.md')))
    assert.equal(Buffer.compare(readFileSync(join(dstSkills, 'my-skill-codex', 'assets', 'icon.png')), binBytes), 0)

    // 第二次运行必须幂等跳过，绝不再建 my-skill-codex-2！
    const r2 = await migrateSkills(srcSkills, null, { skillsTargetDir: dstSkills })
    assert.equal(r2.summary.migrated, 0)
    assert.equal(existsSync(join(dstSkills, 'my-skill-codex-2')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('指令适配：Windows 反斜杠 ~\\.codex\\tools 改写 + 英文停用词不误报 MCP 警告', async () => {
  const text = 'Run ~\\.codex\\tools\\toolbox\\run.exe and use MCP or local MCP for queries.'
  const res = adaptCodexReferences(text, { codexHome: 'C:\\Users\\demo\\.codex', dshHome: 'C:\\Users\\demo\\.dsh', mcpServers: [] })
  assert.equal(res.changes.length, 1)
  assert.ok(res.adapted.includes('C:\\Users\\demo\\.dsh\\codex2dsh\\tools\\toolbox'))
  assert.equal(res.warnings.length, 0, `不应误报普通英文停用词：${res.warnings.join('; ')}`)

  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-ins2-'))
  mkdirSync(join(root, 'codex'), { recursive: true })
  writeFileSync(join(root, 'codex', 'AGENTS.md'), '# hello\n', 'utf8')
  try {
    const p = await planInstructionsMigration(join(root, 'codex'), { dshHome: join(root, 'custom-dsh') })
    assert.ok(p.items[0].target.includes('custom-dsh'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('记忆 v2 探测与 dsh-mnemon dryRun 预览不写盘', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-mem2-'))
  const codexHome = join(root, 'codex')
  const mnemonRoot = join(root, 'mnemon')
  mkdirSync(join(codexHome, 'memories_v2'), { recursive: true })
  writeFileSync(join(codexHome, 'memories_v2', 'memory_summary.md'), '## User Profile\n测试用户\n', 'utf8')
  try {
    const info = analyzeMemory(codexHome)
    assert.equal(info.files.length, 1)
    const dry = await importMemoryToMnemon({ codexHome, dshHome: join(root, 'dsh'), mnemonRoot, dryRun: true })
    assert.equal(dry.previewed, true)
    assert.equal(existsSync(join(mnemonRoot, 'runtime', 'memories.json')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('标题回填未传 opts.codexHome 不崩溃 + DSH v4 文件名 + regroup 缺失目录安全返回数组', async () => {
  const ctx = {
    get(name) {
      if (name === 'sessionPersistence') {
        return { list: async () => [], readFrom: async () => ({ events: [] }), append: async () => {} }
      }
      return undefined
    },
  }
  const rep = await planTitleBackfill(ctx, { dryRun: true })
  assert.equal(rep.ok, true)

  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-v4-'))
  const sdir = join(root, 'sessions', '--demo--', 'import-abc')
  mkdirSync(sdir, { recursive: true })
  const header = JSON.stringify({ type: 'session', version: 4, id: 'import-abc', createdAt: 1, isSeeded: false, delegationDepth: 0, cwd: 'C:\\tmp' })
  const ev = JSON.stringify({ type: 'session/imported', seq: 0, time: 1, data: { tool: 'codex', sourceId: 'abc' } })
  writeFileSync(join(sdir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(header + '\n' + ev + '\n', 'utf8')))
  writeFileSync(join(root, 'session_index.jsonl'), '{"id":"abc","thread_name":"V4 会话标题"}\n', 'utf8')
  try {
    const scan = await scanTitleBackfillStandalone(root, join(root, 'sessions'))
    assert.equal(scan.planned.length, 1)
    assert.equal(scan.planned[0].title, 'V4 会话标题')

    const rg = await scanRegroupStandalone(root, join(root, 'sessions'), { dryRun: false, regroupDir: join(root, 'not-exists') })
    assert.ok(Array.isArray(rg.applied))
    assert.ok(rg.warnings.some((w) => w.includes('不存在')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('斜杠命令 /codex2dsh 注册与 help / preview 执行', async () => {
  const cmds = []
  const dispose = registerCommands({}, {
    register(def) {
      cmds.push(def)
      return () => {}
    },
  }, tmpdir())
  assert.equal(typeof dispose, 'function')
  assert.equal(cmds.length, 1)
  const helpOut = await cmds[0].handler({ rawInput: 'help' })
  assert.ok(helpOut.includes('/codex2dsh preview'))
})

test('独立 Web UI 服务器（codex2dsh ui）路由与静态页面正常响应', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-ui-'))
  const srv = await startStandaloneUiServer({ port: 0, codexHome: root, dshHome: root, ledgerDir: root })
  try {
    const rHtml = await fetch(`${srv.url}/`)
    assert.equal(rHtml.status, 200)
    const html = await rHtml.text()
    assert.ok(html.includes('--dsw-alias-bg-base'))
    assert.ok(html.includes('/codex2dsh/client.js'))

    const rJs = await fetch(`${srv.url}/codex2dsh/client.js`)
    assert.equal(rJs.status, 200)
    assert.ok((await rJs.text()).includes('settings.section'))

    const rStatus = await fetch(`${srv.url}/codex2dsh/status?codexHome=${encodeURIComponent(root)}`)
    assert.equal(rStatus.status, 200)
    const data = await rStatus.json()
    assert.equal(data.ok, true)
    assert.equal(data.standalone, true)
    assert.equal(data.dshHome, root, 'standalone 服务器必须严格透传默认 dshHome 防止写入真实 ~/.dsh')
  } finally {
    await srv.close()
    rmSync(root, { recursive: true, force: true })
  }
})
