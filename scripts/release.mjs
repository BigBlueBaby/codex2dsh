// scripts/release.mjs —— codex2dsh 全自动发版脚本（对齐 agent-deck 规范 + OIDC 自动发 npm）
//
// 流程：
//   1. 校验语义化版本号（SemVer）及 CHANGELOG.md 是否已写该版本说明；
//   2. 同步更新 package.json 与 package-lock.json（同时确保 lockfile 指向官方 registry.npmjs.org）；
//   3. 依次运行 lint、check:fixtures、coverage（≥75%）、L3 冒烟与 npm pack --dry-run；
//   4. 传入 --push 时：自动提交 chore(release): v<ver>、打附注标签 v<ver> 并推送 origin main v<ver>，
//      触发 GitHub Actions CI + OIDC Trusted Publishing 自动发布到 npm 并生成 GitHub Release。
//
// 用法：
//   npm run release -- 1.1.0          # 本地同步版本号并跑完所有发版门禁（不推送）
//   npm run release -- 1.1.0 --push   # 全自动完成门禁 + 提交 + 打标 + 推送触发 npm/GitHub 发版

import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: opts.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    shell: process.platform === 'win32' && cmd === 'npm',
  })
  if (res.status !== 0) {
    const detail = opts.capture ? `\n${res.stderr || res.stdout}` : ''
    throw new Error(`命令执行失败 (${res.status}): ${cmd} ${args.join(' ')}${detail}`)
  }
  return res.stdout ?? ''
}

function main() {
  const args = process.argv.slice(2)
  const rawVer = (args.find((a) => !a.startsWith('-')) || '').trim().replace(/^v/i, '')
  const doPush = args.includes('--push')
  const skipVerify = args.includes('--skip-verify')

  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(rawVer)) {
    console.error('用法：npm run release -- <semver> [--push] [--skip-verify]\n示例：npm run release -- 1.1.0 --push')
    process.exit(1)
  }

  // 1) 校验 CHANGELOG.md 包含本版本节
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  if (!changelog.includes(`## [${rawVer}]`)) {
    throw new Error(`CHANGELOG.md 尚未包含 "## [${rawVer}]" 变更说明，请先补充后再发版`)
  }

  // 2) 同步 package.json 版本
  const pkgPath = join(ROOT, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  const prevVer = pkg.version
  pkg.version = rawVer
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')

  // 3) 同步 package-lock.json 并强制官方 registry.npmjs.org（防新版 npm EALLOWREMOTE）
  const lockPath = join(ROOT, 'package-lock.json')
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
  lock.version = rawVer
  if (lock.packages && lock.packages['']) lock.packages[''].version = rawVer
  const lockText = `${JSON.stringify(lock, null, 2)}\n`.replace(/https:\/\/registry\.npmmirror\.com\//g, 'https://registry.npmjs.org/')
  writeFileSync(lockPath, lockText, 'utf8')
  console.log(`[OK] 版本号已同步：${prevVer} -> ${rawVer}（package.json + package-lock.json）`)

  // 4) 全量质量门禁
  if (!skipVerify) {
    console.log('[RUN] 正在执行全量发版门禁（lint + check:fixtures + coverage + smoke + pack）...')
    run('npm', ['run', 'lint'])
    run('npm', ['run', 'check:fixtures'])
    run('npm', ['run', 'coverage'])
    run(process.execPath, ['.github/scripts/smoke.mjs'])
    run('npm', ['pack', '--dry-run'])
  }

  if (!doPush) {
    console.log(`\n[READY] codex2dsh v${rawVer} 已通过全部发版检查！`)
    console.log(`运行以下命令即可全自动提交、打标并触发 OIDC 自动发布到 npm + GitHub Release：`)
    console.log(`  npm run release -- ${rawVer} --push --skip-verify\n`)
    return
  }

  // 5) 自动提交、打标并推送（触发 GitHub Actions OIDC npm publish + GitHub Release）
  const status = run('git', ['status', '--porcelain'], { capture: true }).trim()
  if (status) {
    run('git', ['add', '--', 'package.json', 'package-lock.json', 'CHANGELOG.md'])
    const staged = run('git', ['diff', '--cached', '--name-only'], { capture: true }).trim()
    if (staged) {
      run('git', ['commit', '-m', `chore(release): v${rawVer}`])
    }
  }
  const tagExists = run('git', ['tag', '-l', `v${rawVer}`], { capture: true }).trim()
  if (!tagExists) {
    run('git', ['tag', '-a', `v${rawVer}`, '-m', `codex2dsh v${rawVer}`])
  }
  run('git', ['push', 'origin', 'main', `v${rawVer}`])
  console.log(`\n[PUBLISHED] 已推送 main 与标签 v${rawVer}，GitHub Actions 正在通过 OIDC 自动发布到 npm 与 GitHub Release！`)
}

try {
  main()
} catch (err) {
  console.error('[FAIL RELEASE]', err.message)
  process.exit(1)
}
