// .github/scripts/lint.mjs —— 零依赖语法与基础代码卫生校验（替代缺失的 eslint）
//
// 逐文件执行 `node --check` 校验 ESM/CJS 语法，并检查 client/index.js 的 i18n 键对称性。

import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(import.meta.url), '..', '..', '..')
const DIRS = ['lib', 'bin', 'client', 'scripts', 'test', '.github/scripts']
const files = [join(root, 'index.mjs')]

function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'fixtures') continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (['.mjs', '.js'].includes(extname(e.name))) files.push(p)
  }
}

for (const d of DIRS) walk(join(root, d))

let failures = 0
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
  } catch (err) {
    failures++
    console.error(`[lint] 语法错误 ${file}:\n${err.stderr?.toString() || err.message}`)
  }
}

// 检查 client/index.js 中 zh / en 字典键完全一致
const clientSrc = readFileSync(join(root, 'client', 'index.js'), 'utf8')
const zhMatch = /zh:\s*\{([\s\S]*?)\n\s*\},\s*\n\s*en:\s*\{([\s\S]*?)\n\s*\},/.exec(clientSrc)
if (zhMatch) {
  const keysOf = (block) => [...block.matchAll(/"([^"]+)":/g)].map((m) => m[1])
  const zhKeys = new Set(keysOf(zhMatch[1]))
  const enKeys = new Set(keysOf(zhMatch[2]))
  for (const k of zhKeys) {
    if (!enKeys.has(k)) {
      failures++
      console.error(`[lint] client/index.js DICT.en 缺少键: "${k}"`)
    }
  }
  for (const k of enKeys) {
    if (!zhKeys.has(k)) {
      failures++
      console.error(`[lint] client/index.js DICT.zh 缺少键: "${k}"`)
    }
  }
}

if (failures > 0) {
  console.error(`\n[lint] 失败：共发现 ${failures} 处问题`)
  process.exit(1)
}
console.log(`[lint] 通过：已校验 ${files.length} 个脚本语法与双语字典完整性。`)
