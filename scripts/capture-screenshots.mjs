// scripts/capture-screenshots.mjs —— 基于纯脱敏演示环境自动生成 README 2x 亮/暗双主题高清截图
//
// 零外部依赖（使用 Node 22+ 原生 WebSocket + 本地 Chrome/Edge Headless CDP）：
//   1. 在临时目录构建完全脱敏的 Codex 0.179 + DSH 0.3 演示环境（不含任何本机路径或凭据）；
//   2. 启动 startStandaloneUiServer 挂载演示环境；
//   3. 依次模拟真实交互并截取 2x HiDPI 亮/暗双主题 PNG 到 assets/screenshots/。

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { zstdCompressSync } from 'node:zlib'
import { startStandaloneUiServer } from '../lib/standalone-ui.mjs'
import { runMcpMigration, installMcpLocalBundle } from '../lib/mcp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'assets', 'screenshots')

function findBrowser() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  return candidates.find((p) => existsSync(p))
}

/** 构造 100% 脱敏的 Codex 0.179 + DSH 0.3 演示沙箱 */
async function createDemoSandbox() {
  const root = mkdtempSync(join(tmpdir(), 'codex2dsh-demo-'))
  const codexHome = join(root, '.codex')
  const dshHome = join(root, '.dsh')
  const ledgerDir = join(dshHome, 'codex2dsh')
  const toolDir = join(codexHome, 'tools', 'mcp-toolbox')

  mkdirSync(toolDir, { recursive: true })
  writeFileSync(join(toolDir, 'toolbox.exe'), 'DEMO-BINARY-PLACEHOLDER', 'utf8')
  writeFileSync(join(toolDir, 'tools.yaml'), 'sources: {}\n', 'utf8')

  writeFileSync(join(codexHome, 'config.toml'), [
    'model = "gpt-5.3-codex"',
    'model_provider = "openai-compat"',
    'model_reasoning_effort = "high"',
    '',
    '[model_providers.openai-compat]',
    'name = "OpenAI Compatible Gateway"',
    'base_url = "https://api.example.com/v1"',
    'wire_api = "responses"',
    '',
    '[mcp_servers.github-copilot]',
    'enabled = true',
    'url = "https://api.githubcopilot.com/mcp/"',
    'bearer_token_env_var = "GITHUB_PERSONAL_ACCESS_TOKEN"',
    '',
    '[mcp_servers.mcp-toolbox]',
    'enabled = true',
    `command = '${join(toolDir, 'toolbox.exe')}'`,
    `args = ["--stdio", "--tools-file", "${join(toolDir, 'tools.yaml').replace(/\\/g, '\\\\')}"]`,
    'tool_timeout_sec = 60',
    '',
    '[mcp_servers.playwright]',
    'enabled = true',
    'command = "npx"',
    'args = [',
    '  "-y",',
    '  "@playwright/mcp@latest",',
    '  "--headless",',
    ']',
    '',
    '[mcp_servers.figma-developer]',
    'enabled = true',
    'command = "npx"',
    'args = ["-y", "figma-developer-mcp", "--stdio"]',
    'env_vars = ["FIGMA_API_KEY"]',
    '',
    '[mcp_servers.legacy-sqlite]',
    'enabled = false',
    'command = "npx"',
    'args = ["legacy-sqlite-mcp"]',
    '',
    '[windows]',
    'sandbox = "restricted"',
    '',
    '[features]',
    'memories = true',
  ].join('\n'), 'utf8')

  // Skills
  for (const [name, desc, extra] of [
    ['code-review', 'Structured code review checklist for pull requests.', ['references']],
    ['sql-audit', 'Read-only SQL safety & dialect compatibility verifier.', ['scripts', 'references']],
    ['api-contract', 'OpenAPI schema & contract consistency checker.', ['assets']],
    ['release-notes', 'Generate bilingual release notes from commit history.', []],
  ]) {
    const dir = join(codexHome, 'skills', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\n# ${name}\n\nDemo skill content.\n`, 'utf8')
    for (const sub of extra) {
      mkdirSync(join(dir, sub), { recursive: true })
      writeFileSync(join(dir, sub, 'README.md'), `# ${sub}\n`, 'utf8')
    }
  }

  // Instructions & Memories
  writeFileSync(join(codexHome, 'AGENTS.md'), '# Global Rules\n\n- Use `mcp__mcp-toolbox__query` for database inspection.\n- Keep commits focused and well tested.\n', 'utf8')
  mkdirSync(join(codexHome, 'memories'), { recursive: true })
  mkdirSync(join(codexHome, 'memories_v2'), { recursive: true })
  writeFileSync(join(codexHome, 'memories', 'MEMORY.md'), '# Long-term Memory\n\n- Prefer TypeScript strict mode.\n', 'utf8')
  writeFileSync(join(codexHome, 'memories', 'memory_summary.md'), '## User Profile\nFull-stack engineer working with DSH & Codex.\n\n## User preferences\n- Prefer concise Chinese summaries.\n', 'utf8')
  writeFileSync(join(codexHome, 'memories_v2', 'raw_memories.md'), '# Raw Memories v2\n', 'utf8')

  // Sessions (.jsonl + .jsonl.zst + archived)
  const sessDay = join(codexHome, 'sessions', '2026', '12', '20')
  const archDay = join(codexHome, 'archived_sessions')
  mkdirSync(sessDay, { recursive: true })
  mkdirSync(archDay, { recursive: true })
  const sampleLine = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Demo session' }] } }) + '\n'
  const zstBuf = zstdCompressSync(Buffer.from(sampleLine, 'utf8'))
  for (let i = 1; i <= 18; i++) {
    writeFileSync(join(sessDay, `rollout-2026-12-20T10-${String(i).padStart(2, '0')}-00-demo${i}.jsonl.zst`), zstBuf)
  }
  for (let i = 1; i <= 4; i++) {
    writeFileSync(join(sessDay, `rollout-2026-12-18T09-0${i}-00-plain${i}.jsonl`), sampleLine, 'utf8')
  }
  writeFileSync(join(archDay, 'rollout-2026-11-01T08-00-00-arch1.jsonl.zst'), zstBuf)

  // Secret files (isolated)
  writeFileSync(join(codexHome, 'auth.json'), '{"demo":true}\n', 'utf8')
  writeFileSync(join(codexHome, '.codex-global-state.json'), '{"projectless-thread-ids":[]}\n', 'utf8')

  // DSH desktop profile
  const profDir = join(dshHome, 'profiles', 'desktop')
  mkdirSync(profDir, { recursive: true })
  writeFileSync(join(profDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'dsh-chat-import'] } },
  }, null, 2) + '\n', 'utf8')
  writeFileSync(join(profDir, 'cordis.patch.yml'), '[]\n', 'utf8')
  mkdirSync(join(profDir, 'node_modules', 'dsh-chat-import'), { recursive: true })

  // 预先安装一次 MCP 镜像与 Local Bundle，使桌面 profile 显示已挂载状态且有真实台账
  const mcpRes = await runMcpMigration({ codexHome, dshHome, apply: true, maskSecrets: true }, { ledgerDir })
  if (mcpRes.yamlPreview) {
    installMcpLocalBundle({ dshHome, profile: 'desktop', mirrorContent: mcpRes.yamlPreview, bundleName: 'codex2dsh-mcp', ledgerDir })
  }

  return { root, codexHome, dshHome, ledgerDir }
}

/** 轻量 CDP 客户端（使用 Node 内置 WebSocket） */
async function connectCdp(port) {
  let target = null
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = await res.json()
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (target) break
    } catch { /* wait */ }
    await delay(150)
  }
  if (!target) throw new Error('无法连接到 Headless Browser CDP')

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data))
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    }
  })

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

  return {
    send,
    evalJs: async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error')
      return r.result?.value
    },
    close: () => ws.close(),
  }
}

async function main() {
  const browserPath = findBrowser()
  if (!browserPath) {
    console.error('[screenshots] 未找到 Chrome 或 Edge，请安装后重试')
    process.exit(1)
  }
  mkdirSync(OUT_DIR, { recursive: true })
  const demo = await createDemoSandbox()
  const srv = await startStandaloneUiServer({
    port: 0,
    codexHome: demo.codexHome,
    dshHome: demo.dshHome,
    ledgerDir: demo.ledgerDir,
  })
  const cdpPort = 9333 + Math.floor(Math.random() * 500)
  const userDataDir = join(demo.root, 'chrome-profile')
  const proc = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: 'ignore' })

  try {
    const cdp = await connectCdp(cdpPort)
    await cdp.send('Page.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1180,
      height: 920,
      deviceScaleFactor: 2,
      mobile: false,
    })

    await cdp.send('Page.navigate', { url: srv.url })
    await delay(1400)

    // 把界面中的临时路径视觉脱敏为简洁通用的 ~/.codex 与 ~/.dsh（更美观且跨平台通用）
    const maskDemoPaths = async () => {
      await cdp.evalJs(`(() => {
        const inp = document.querySelector('input.c2d-input.c2d-mono');
        if (inp) inp.value = '~/.codex';
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (node.nodeValue && node.nodeValue.includes(${JSON.stringify(demo.root)})) {
            node.nodeValue = node.nodeValue
              .split(${JSON.stringify(demo.codexHome)}).join('~/.codex')
              .split(${JSON.stringify(demo.dshHome)}).join('~/.dsh')
              .split(${JSON.stringify(demo.root)}).join('~');
          }
        }
      })()`)
    }

    const setTheme = async (dark) => {
      await cdp.evalJs(`(() => {
        if (${dark}) document.body.setAttribute('data-ds-dark-theme', 'true');
        else document.body.removeAttribute('data-ds-dark-theme');
        const btn = document.getElementById('toggle-theme');
        if (btn) btn.textContent = ${dark} ? '切换亮色' : '切换暗色';
      })()`)
      await delay(200)
    }

    const clickButtonText = async (text) => {
      await cdp.evalJs(`(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const b = btns.find((x) => x.textContent && x.textContent.trim() === ${JSON.stringify(text)});
        if (b) b.click();
      })()`)
    }

    const capture = async (fileName) => {
      await maskDemoPaths()
      await delay(150)
      const h = await cdp.evalJs('Math.min(1180, Math.max(820, document.documentElement.scrollHeight))')
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1180,
        height: Math.round(h),
        deviceScaleFactor: 2,
        mobile: false,
      })
      await delay(120)
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(OUT_DIR, fileName), Buffer.from(data, 'base64'))
      console.log(`[screenshots] ✔ assets/screenshots/${fileName} (1180x${Math.round(h)} @2x)`)
    }

    // 场景 1：首页「一键迁移」点击预览全部 → 100% 进度 + 诊断台（亮/暗双图）
    await clickButtonText('预览全部（零写入）')
    await delay(1200)
    await setTheme(false)
    await capture('overview-light.png')
    await setTheme(true)
    await capture('overview-dark.png')

    // 场景 2：「MCP 服务器」Tab + 点击「预览」展开 YAML 代码块（亮/暗双图）
    await clickButtonText('MCP 服务器')
    await delay(350)
    await clickButtonText('预览')
    await delay(500)
    await setTheme(false)
    await capture('mcp-light.png')
    await setTheme(true)
    await capture('mcp-dark.png')

    // 场景 3：「体检与台账」Tab + 点击「可调用性验证」（亮/暗双图）
    await clickButtonText('体检与台账')
    await delay(350)
    await clickButtonText('可调用性验证')
    await delay(500)
    await setTheme(false)
    await capture('diagnostics-light.png')
    await setTheme(true)
    await capture('diagnostics-dark.png')

    cdp.close()
  } finally {
    try { proc.kill() } catch { /* ignore */ }
    await srv.close()
    await delay(300)
    rmSync(demo.root, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error('[screenshots] 失败:', err)
  process.exit(1)
})
