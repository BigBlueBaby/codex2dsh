// lib/skills.mjs —— 技能转换（Codex skills → DSH 技能资产）
//
// 核心升级（v1.0.0）：
//   1. 修复 include: [] 空数组误全选问题；
//   2. 修复同名冲突消歧（<name>-codex）非幂等缺陷：二次运行若已存在内容相同的
//      <name>-codex(-N) 则直接幂等跳过，不再无限叠加 -codex-2/-codex-3；
//   3. 完整复制技能全部附属资源（scripts/references/assets/templates 等所有子目录与文件），
//      使用 Buffer.compare 做二进制安全比对，不再用 utf8 字符串比对二进制；
//   4. 支持 DSH 0.3 专属目录（~/.dsh/skills，rank 400 优先）与跨代理目录（~/.agents/skills，rank 500）。

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendLedger } from './ledger.mjs'
import { makeReport } from './report.mjs'

// 运行时/市场分发技能判定（目录名特征）
const RUNTIME_DIR_RE = /^(\.|codex-primary-runtime)/i
const MARKETPLACE_DIR_RE = /openai-bundled|openai-primary-runtime/i

/** 判定技能目录是否可迁移 */
export function classifySkillDir(name) {
  if (RUNTIME_DIR_RE.test(name)) return 'runtime'
  if (MARKETPLACE_DIR_RE.test(name)) return 'marketplace'
  return 'candidate'
}

/** 解析 frontmatter：{ fm: 键值对 | null, body, raw, exists } */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  if (!m) return { fm: null, body: text, raw: null, exists: false }
  const kv = {}
  for (const line of m[1].split(/\r?\n/)) {
    const eq = line.indexOf(':')
    if (eq <= 0) continue
    kv[line.slice(0, eq).trim()] = line.slice(eq + 1).trim()
  }
  return { fm: kv, body: text.slice(m[0].length), raw: m[1], exists: true }
}

/** 生成补全的 frontmatter（无 frontmatter 时用目录名 + 首段） */
export function buildAutoFrontmatter(name, body) {
  const firstPara = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('#')) ?? ''
  const description = (firstPara.slice(0, 80) || '（由 codex2dsh 自动补全）').replace(/['"]/g, '')
  return `name: ${name}\ndescription: ${description}\n`
}

/** 在 frontmatter 尾部追加 DSH 标记 */
export function addDshMarkers(rawFm, source) {
  return rawFm.trimEnd() + `\nkind: dsh\nsource: ${source}\n`
}

/** 组装转换后的 SKILL.md 文本；返回 null 表示不可转换（缺 frontmatter 且不补全） */
export function convertSkillText(skillName, text, { fixFrontmatter = false } = {}) {
  const { fm, body, raw, exists } = parseFrontmatter(text)
  if (!exists) {
    if (!fixFrontmatter) return null
    return `---\n${buildAutoFrontmatter(skillName, body)}kind: dsh\nsource: codex\n---\n${body}`
  }
  if (fm.kind === 'dsh') return null // 已适配，跳过
  return `---\n${addDshMarkers(raw, 'codex')}---\n${body}`
}

/** 递归复制技能附属文件/目录（二进制安全比对，跳过顶层 SKILL.md） */
function copySkillAssets(srcDir, dstDir, collisions, isRoot = true) {
  if (!existsSync(srcDir)) return 0
  let copied = 0
  for (const e of readdirSync(srcDir, { withFileTypes: true })) {
    if (isRoot && e.isFile() && e.name.toLowerCase() === 'skill.md') continue
    if (e.name === '.git' || e.name === 'node_modules') continue
    const s = join(srcDir, e.name)
    const d = join(dstDir, e.name)
    if (e.isDirectory()) {
      mkdirSync(d, { recursive: true })
      copied += copySkillAssets(s, d, collisions, false)
    } else if (e.isFile()) {
      mkdirSync(dstDir, { recursive: true })
      const srcBuf = readFileSync(s)
      if (existsSync(d)) {
        const dstBuf = readFileSync(d)
        if (Buffer.compare(srcBuf, dstBuf) !== 0) {
          collisions.push(e.name)
          writeFileSync(d, srcBuf)
          copied++
        }
      } else {
        writeFileSync(d, srcBuf)
        copied++
      }
    }
  }
  return copied
}

/** 解析技能实际落盘根目录：支持显式 skillsTargetDir（如 ~/.dsh/skills）或旧版 agentsHome（<agentsHome>/skills） */
export function resolveSkillsRoot(opts = {}) {
  if (opts.skillsTargetDir) return opts.skillsTargetDir
  if (opts.agentsHome) return join(opts.agentsHome, 'skills')
  return null
}

/** 查找已有相同内容的消歧目录，或计算下一个空闲消歧目录（<name>-codex、-2、-3...） */
function resolveDisambiguatedTarget(skillsRoot, name, expectedContent) {
  for (let i = 1; i < 1000; i++) {
    const altName = `${name}-codex${i === 1 ? '' : `-${i}`}`
    const altDir = join(skillsRoot, altName)
    if (!existsSync(altDir)) {
      return { matched: false, dir: altDir, altName }
    }
    const mdPath = join(altDir, 'SKILL.md')
    if (existsSync(mdPath)) {
      try {
        if (readFileSync(mdPath, 'utf8') === expectedContent) {
          return { matched: true, dir: altDir, altName }
        }
      } catch { /* ignore */ }
    }
  }
  return { matched: false, dir: join(skillsRoot, `${name}-codex`), altName: `${name}-codex` }
}

/** 读取目标 SKILL.md 内容（不存在返回 null） */
function readTargetContent(skillsRoot, name) {
  const p = join(skillsRoot, name, 'SKILL.md')
  return existsSync(p) ? readFileSync(p, 'utf8') : null
}

/** 列出技能目录内除 SKILL.md 外的顶层附属项 */
function listExtraEntries(skillPath) {
  try {
    return readdirSync(skillPath, { withFileTypes: true })
      .filter((e) => e.name.toLowerCase() !== 'skill.md' && e.name !== '.git' && e.name !== 'node_modules')
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
  } catch {
    return []
  }
}

/**
 * 分析技能目录（只读）：返回逐技能条目与转换内容。
 * 注意：opts.include 传空数组 [] 表示显式不选任何技能。
 */
export async function analyzeSkills(skillsDir, opts = {}) {
  const skillsRoot = resolveSkillsRoot(opts)
  const fixFrontmatter = opts.fixFrontmatter === true
  const include = Array.isArray(opts.include) ? new Set(opts.include) : null
  const exclude = Array.isArray(opts.exclude) && opts.exclude.length ? opts.exclude : null
  const isExcluded = (name) => {
    if (include !== null && !include.has(name)) return true
    if (exclude && exclude.some((e) => e === name || (e.endsWith('*') && name.startsWith(e.slice(0, -1))))) return true
    return false
  }
  if (!existsSync(skillsDir)) return []
  const entries = []
  for (const dirent of readdirSync(skillsDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue
    const name = dirent.name
    const cls = classifySkillDir(name)
    if (cls !== 'candidate') {
      entries.push({ name, status: 'skipped', kind: cls, note: cls === 'runtime' ? '运行时/系统技能' : 'Codex 市场分发技能' })
      continue
    }
    if (isExcluded(name)) {
      entries.push({ name, status: 'skipped', kind: 'skill', note: '未选中（include/exclude），跳过' })
      continue
    }
    const skillPath = join(skillsDir, name)
    const mdPath = join(skillPath, 'SKILL.md')
    if (!existsSync(mdPath)) {
      entries.push({ name, status: 'invalid', kind: 'skill', note: '缺少 SKILL.md' })
      continue
    }
    const original = readFileSync(mdPath, 'utf8')
    const fmInfo = parseFrontmatter(original)
    const content = convertSkillText(name, original, { fixFrontmatter })
    const extraDirs = listExtraEntries(skillPath)
    if (content === null) {
      entries.push({
        name,
        status: 'skipped',
        kind: 'skill',
        skillPath,
        hasFrontmatter: fmInfo.exists,
        extraDirs,
        note: fmInfo.exists
          ? '源已带 kind: dsh，跳过（避免重复迁移）'
          : '缺少 frontmatter（勾选「自动补全 frontmatter」后可迁移）',
      })
      continue
    }

    // 目标状态判定（含消歧目录的幂等比对）
    let status = 'ok'
    let targetDir = null
    let conflicted = false
    let note
    if (skillsRoot) {
      const direct = join(skillsRoot, name)
      const existing = readTargetContent(skillsRoot, name)
      if (existing !== null) {
        if (existing === content) {
          status = 'skipped'
          targetDir = direct
          note = '目标内容相同，幂等跳过'
        } else {
          const dis = resolveDisambiguatedTarget(skillsRoot, name, content)
          if (dis.matched && opts.force !== true) {
            status = 'skipped'
            targetDir = dis.dir
            note = `消歧目标 ${dis.altName} 内容相同，幂等跳过`
          } else {
            conflicted = true
            targetDir = dis.dir
            note = `目标同名且内容不同，将消歧为 ${dis.altName}（勾选 force 可直接覆盖原名目录）`
          }
        }
      } else {
        targetDir = direct
      }
    }
    entries.push({
      name,
      status,
      kind: 'skill',
      skillPath,
      hasFrontmatter: fmInfo.exists,
      extraDirs,
      content,
      targetDir,
      conflicted,
      note,
    })
  }
  return entries
}

/** 预览技能迁移（dry-run，零副作用） */
export async function planSkillsMigration(skillsDir, opts = {}) {
  const entries = await analyzeSkills(skillsDir, opts)
  const items = entries.map((e) => ({
    kind: 'skill',
    name: e.name,
    status: e.status === 'ok' ? 'previewed' : e.status,
    target: e.targetDir ? join(e.targetDir, 'SKILL.md') : undefined,
    note: e.note || (e.extraDirs?.length ? `附带资源：${e.extraDirs.join(', ')}` : undefined),
  }))
  const warnings = []
  if (Array.isArray(opts.include) && opts.include.length === 0) {
    warnings.push('当前未勾选任何技能（include 为空）')
  }
  return makeReport({ items, warnings, previewed: true })
}

/**
 * 执行技能迁移（apply 语义）。
 * @param {string} skillsDir Codex 技能源目录
 * @param {string} agentsHomeOrNull 旧签名兼容参数（<agentsHome>/skills）；若 opts.skillsTargetDir 提供则优先用它
 * @param {object} [opts]
 */
export async function migrateSkills(skillsDir, agentsHomeOrNull, opts = {}) {
  const ledgerDir = opts.ledgerDir
  const skillsRoot = opts.skillsTargetDir || (agentsHomeOrNull ? join(agentsHomeOrNull, 'skills') : null)
  const entries = await analyzeSkills(skillsDir, {
    skillsTargetDir: skillsRoot,
    fixFrontmatter: opts.fixFrontmatter,
    force: opts.force,
    include: opts.include,
    exclude: opts.exclude,
  })
  const items = []
  const warnings = []

  if (Array.isArray(opts.include) && opts.include.length === 0) {
    warnings.push('当前未勾选任何技能（include 为空），未写入文件')
  }

  for (const e of entries) {
    if (e.status !== 'ok') {
      items.push({
        kind: 'skill',
        name: e.name,
        status: e.status,
        target: e.targetDir ? join(e.targetDir, 'SKILL.md') : undefined,
        note: e.note,
      })
      continue
    }
    let targetDir = e.targetDir
    let overwrite = false
    if (e.conflicted && opts.force === true && skillsRoot) {
      targetDir = join(skillsRoot, e.name)
      overwrite = true
    }
    if (!targetDir) continue
    mkdirSync(targetDir, { recursive: true })
    const targetMd = join(targetDir, 'SKILL.md')

    const existing = existsSync(targetMd) ? readFileSync(targetMd, 'utf8') : null
    if (existing === e.content) {
      items.push({ kind: 'skill', name: e.name, status: 'skipped', target: targetMd, note: '目标内容相同，幂等跳过' })
      continue
    }
    if (existing !== null && !overwrite) {
      items.push({ kind: 'skill', name: e.name, status: 'skipped', target: targetMd, note: '目标存在且未请求 force，跳过' })
      continue
    }

    writeFileSync(targetMd, e.content, 'utf8')
    const collisions = []
    const extraCopied = copySkillAssets(e.skillPath, targetDir, collisions, true)
    if (collisions.length) {
      warnings.push(`技能 ${e.name} 的附属文件有 ${collisions.length} 个同名冲突已覆盖：${collisions.join(', ')}`)
    }
    if (ledgerDir) {
      appendLedger(ledgerDir, {
        tool: 'migrate_codex_skills',
        source: join(e.skillPath, 'SKILL.md'),
        target: targetMd,
        status: 'migrated',
      })
    }
    items.push({
      kind: 'skill',
      name: e.name,
      status: 'migrated',
      target: targetMd,
      note: overwrite
        ? `force 覆盖既有目标${extraCopied ? `，同步 ${extraCopied} 个附属文件` : ''}`
        : (e.conflicted
            ? `目标同名且内容不同，已消歧为 ${targetDir.split(/[\\/]/).pop()}${extraCopied ? `（含 ${extraCopied} 个附属文件）` : ''}`
            : `frontmatter 已追加 kind: dsh / source: codex${extraCopied ? `，随迁 ${extraCopied} 个附属文件` : ''}`),
    })
  }

  return makeReport({ items, warnings, ledgerPath: ledgerDir })
}
