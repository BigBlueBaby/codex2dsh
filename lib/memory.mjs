// lib/memory.mjs —— 记忆迁移（Codex memories / memories_v2 / sqlite → DSH & dsh-mnemon）
//
// 核心升级（v1.0.0）：
//   1. 同时支持 Codex memories/ 与新版 memories_v2/（及 memories_1.sqlite / memories_v2_1.sqlite）；
//   2. 使用 os.homedir() 解析 ~/.mnemon（修复跨平台环境变量缺失问题）；
//   3. importMemoryToMnemon 新增 dryRun 预览模式，可在 Web 面板与 CLI 安全预览后再写入。

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { parseCodexConfig } from './config.mjs'
import { appendLedger } from './ledger.mjs'
import { makeReport } from './report.mjs'
import { resolveCodexHome, resolveDshHome, resolveMnemonRoot } from './paths.mjs'

const TEXT_EXT = ['.md', '.txt', '.markdown']
const JSON_EXT = ['.json']
const CONTENT_COL_RE = /^(content|text|body|message|memory|summary|note|value|prompt|input|raw_memory|rollout_summary)$/i

/** 只读探测 sqlite：返回 { ok, tables, entries } 或 { ok:false, reason } */
export function probeMemorySqlite(dbPath) {
  let DatabaseSync
  try {
    DatabaseSync = process.getBuiltinModule('node:sqlite')?.DatabaseSync
  } catch {
    DatabaseSync = undefined
  }
  if (!DatabaseSync) {
    return { ok: false, reason: 'node:sqlite 不可用（需要 Node ≥ 22.3 且支持内置 sqlite）' }
  }
  let db
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()
      .map((r) => r.name)
    const entries = []
    const maxRows = 200
    for (const table of tables) {
      let cols
      try {
        cols = db.prepare(`SELECT * FROM "${table}" LIMIT 1`).columns()
      } catch {
        continue
      }
      const contentCol = cols.map((c) => c.name).find((n) => CONTENT_COL_RE.test(n))
      if (!contentCol) continue
      const rows = db.prepare(`SELECT "${contentCol}" AS c FROM "${table}" WHERE "${contentCol}" IS NOT NULL AND "${contentCol}" != '' LIMIT ?`)
        .all(maxRows)
      for (const row of rows) {
        const text = String(row.c ?? '').trim()
        if (text) entries.push({ table, text })
      }
    }
    return { ok: true, tables, entries }
  } catch (err) {
    return { ok: false, reason: err.message }
  } finally {
    try { db?.close() } catch { /* 忽略关闭错误 */ }
  }
}

/** 扫描一个记忆目录中的可读文本/JSON 文件 */
function scanMemoryDir(dir, prefix = '') {
  const out = []
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile()) continue
    const dot = e.name.lastIndexOf('.')
    if (dot < 0) continue
    const ext = e.name.slice(dot).toLowerCase()
    if (TEXT_EXT.includes(ext) || JSON_EXT.includes(ext)) {
      const p = join(dir, e.name)
      out.push({
        name: prefix ? join(prefix, e.name) : e.name,
        baseName: e.name,
        path: p,
        size: statSync(p).size,
        kind: TEXT_EXT.includes(ext) ? 'text' : 'json',
      })
    }
  }
  return out
}

/** 分析记忆资产：兼容 memories/ + memories_v2/ 及 memories_1.sqlite + memories_v2_1.sqlite */
export function analyzeMemory(codexHome) {
  const configPath = join(codexHome, 'config.toml')
  let enabled = true
  if (existsSync(configPath)) {
    const { config } = parseCodexConfig(readFileSync(configPath, 'utf8'))
    const features = config.features ?? {}
    const memories = config.memories ?? {}
    enabled = !(features.memories === 'false' || memories.use_memories === 'false')
  }
  const files = [
    ...scanMemoryDir(join(codexHome, 'memories'), ''),
    ...scanMemoryDir(join(codexHome, 'memories_v2'), 'v2'),
  ]
  const sqlitePath = join(codexHome, 'memories_1.sqlite')
  const sqliteV2Path = join(codexHome, 'memories_v2_1.sqlite')
  const sqlite = existsSync(sqlitePath) ? { name: 'memories_1.sqlite', path: sqlitePath, size: statSync(sqlitePath).size } : null
  const sqliteFiles = []
  if (sqlite) sqliteFiles.push(sqlite)
  if (existsSync(sqliteV2Path)) {
    sqliteFiles.push({ name: 'memories_v2_1.sqlite', path: sqliteV2Path, size: statSync(sqliteV2Path).size })
  }
  return { enabled, files, sqlite, sqliteFiles }
}

/** 单文件目标内容（text 类带来源注释；json 原样保留） */
function entryContent(file) {
  const raw = readFileSync(file.path, 'utf8')
  if (file.kind === 'text') {
    return `<!-- codex2dsh: 来源 ${file.path}（迁移自 Codex 记忆，正文未改动） -->\n\n${raw}`
  }
  return raw
}

/** 预览记忆迁移（dry-run，零副作用；sqlite 探测只读） */
export async function planMemoryMigration(codexHome, opts = {}) {
  void opts
  const { enabled, files, sqliteFiles } = analyzeMemory(codexHome)
  const items = []
  if (!enabled) {
    items.push({ kind: 'memory', name: 'memories', status: 'skipped', note: 'Codex 记忆开关未开启（[features]/[memories]），跳过' })
  }
  for (const f of files) {
    items.push({ kind: 'memory', name: f.name.replace(/\\/g, '/'), status: 'previewed', note: `${f.size} bytes（${f.kind}）→ 记忆资产` })
  }
  for (const db of sqliteFiles) {
    const probe = probeMemorySqlite(db.path)
    items.push({
      kind: 'memory',
      name: db.name,
      status: probe.ok ? 'previewed' : 'skipped',
      note: probe.ok
        ? `${db.size} bytes，探测到表 ${probe.tables.length} 个、可提取文本条目 ${probe.entries.length} 条`
        : `${db.size} bytes，只读探测失败（${probe.reason}），降级为引导自查`,
    })
  }
  if (!enabled && files.length === 0 && sqliteFiles.length === 0) {
    items.push({ kind: 'memory', name: 'memories', status: 'skipped', note: '未发现记忆资产' })
  }
  return makeReport({ items, previewed: true })
}

/** 执行记忆迁移（apply 语义） */
export async function migrateMemory(codexHome, outDir, opts = {}) {
  const ledgerDir = opts.ledgerDir
  const { enabled, files, sqliteFiles } = analyzeMemory(codexHome)
  const items = []
  const warnings = []
  const written = []

  if (!enabled) {
    items.push({ kind: 'memory', name: 'memories', status: 'skipped', note: 'Codex 记忆开关未开启，跳过全部记忆迁移' })
    return makeReport({ items, warnings, ledgerPath: ledgerDir })
  }

  for (const f of files) {
    const target = join(outDir, f.name)
    const displayName = f.name.replace(/\\/g, '/')
    const content = entryContent(f)
    const existing = existsSync(target) ? readFileSync(target, 'utf8') : null
    if (existing === content) {
      items.push({ kind: 'memory', name: displayName, status: 'skipped', target, note: '目标内容相同，幂等跳过' })
      continue
    }
    if (existing !== null && opts.force !== true) {
      items.push({ kind: 'memory', name: displayName, status: 'skipped', target, note: `目标已存在且内容不同（${target}）；请勾选 force 覆盖` })
      continue
    }
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, 'utf8')
    written.push({ name: displayName, source: f.path, target })
    items.push({ kind: 'memory', name: displayName, status: 'migrated', target, note: f.kind === 'text' ? '已带来源注释' : 'json 原样保留' })
  }

  for (const db of sqliteFiles) {
    const probe = probeMemorySqlite(db.path)
    const outFileName = db.name === 'memories_1.sqlite' ? 'memory-sqlite.md' : 'memory-sqlite-v2.md'
    if (probe.ok && probe.entries.length) {
      const target = join(outDir, outFileName)
      const md = [
        `<!-- codex2dsh: 来源 ${db.name}（只读提取；条目为逐行文本，未改写源库） -->`,
        '',
        `共提取 ${probe.entries.length} 条记忆（来源表：${[...new Set(probe.entries.map((e) => e.table))].join(', ') || '未知'}）：`,
        '',
        ...probe.entries.map((e) => `- ${e.text.replace(/\r?\n/g, ' ').slice(0, 500)}`),
        '',
      ].join('\n')
      const existing = existsSync(target) ? readFileSync(target, 'utf8') : null
      if (existing === md) {
        items.push({ kind: 'memory', name: outFileName, status: 'skipped', target, note: '目标内容相同，幂等跳过' })
      } else if (existing !== null && opts.force !== true) {
        items.push({ kind: 'memory', name: outFileName, status: 'skipped', target, note: `目标已存在且内容不同（${target}）；请勾选 force 覆盖` })
      } else {
        mkdirSync(outDir, { recursive: true })
        writeFileSync(target, md, 'utf8')
        written.push({ name: outFileName, source: db.path, target })
        items.push({ kind: 'memory', name: outFileName, status: 'migrated', target, note: `从 ${db.name} 只读提取 ${probe.entries.length} 条` })
      }
    } else {
      items.push({
        kind: 'memory',
        name: db.name,
        status: 'skipped',
        note: probe.ok ? '无可提取的文本条目' : `只读探测失败（${probe.reason}），请自查记忆内容`,
      })
    }
  }

  for (const w of written) {
    if (ledgerDir) appendLedger(ledgerDir, { tool: 'migrate_codex_memory', source: w.source, target: w.target, status: 'migrated' })
  }

  return makeReport({ items, warnings, ledgerPath: ledgerDir })
}

// ── dsh-mnemon 记忆导入（全局记忆引擎：storageScope=global → ~/.mnemon）─────────

/** dsh-mnemon Runtime 投影容量（UTF-8 字节，§ 连接后） */
export const MNEMON_RUNTIME_LIMITS = { user: 4096, memory: 10240 }
/** dsh-mnemon 文档导入标题（幂等键） */
export const MNEMON_DOC_TITLES = {
  'MEMORY.md': 'codex2dsh-memory-MEMORY',
  'memory_summary.md': 'codex2dsh-memory-summary',
  'raw_memories.md': 'codex2dsh-memory-raw',
}

/** content 归一：空白折叠为单空格、剔除 § 分隔符 */
export function mnemonEntryContent(text) {
  return String(text ?? '').replace(/\s+/gu, ' ').replace(/§/gu, '').trim()
}

/** 解析 Codex memory_summary.md → dsh-mnemon Runtime 条目候选 */
export function parseMemorySummaryForMnemon(text) {
  const user = []
  const memory = []
  const lines = String(text ?? '').split(/\r?\n/)
  let section = null
  let profileBuf = []
  for (const line of lines) {
    const h = /^##\s+(.+)$/.exec(line)
    if (h) {
      const name = h[1].trim().toLowerCase()
      if (name === 'user profile') { section = 'profile'; profileBuf = []; continue }
      if (name === 'user preferences') { section = 'prefs'; continue }
      if (name === 'general tips') { section = 'tips'; continue }
      if (name === "what's in memory") { section = 'what'; continue }
      section = null
      continue
    }
    if (section === 'profile') {
      profileBuf.push(line)
      continue
    }
    if (section === 'prefs' || section === 'tips') {
      if (/^\s*-\s+/.test(line)) {
        const content = mnemonEntryContent(line.replace(/^\s*-\s+/, ''))
        if (content) (section === 'prefs' ? user : memory).push(content)
      }
      continue
    }
    if (section === 'what') {
      const inner = /^\s*-\s+(?:desc|learnings):\s*(.+)$/.exec(line)
      if (inner) {
        const content = mnemonEntryContent(inner[1])
        if (content && memory.length > 0) {
          memory[memory.length - 1] = memory[memory.length - 1] + '；' + content
        }
        continue
      }
      if (/^\s*-\s+/.test(line)) {
        const title = mnemonEntryContent(line.replace(/^\s*-\s+/, ''))
        if (title) memory.push(title)
      }
    }
  }
  const profile = mnemonEntryContent(profileBuf.join('\n'))
  if (profile) user.unshift(profile)
  return { user, memory }
}

/** 按容量裁剪条目列表（投影 § 连接后的 UTF-8 字节数） */
export function trimMnemonEntries(entries, limitBytes) {
  const out = []
  let used = 0
  for (const e of entries) {
    const add = used === 0 ? Buffer.byteLength(e, 'utf8') : Buffer.byteLength('§' + e, 'utf8')
    if (used + add > limitBytes) break
    out.push(e)
    used += add
  }
  return out
}

/** 复刻 dsh-mnemon renderDocument：frontmatter（YAML 单引号）+ 正文 */
export function renderMnemonDocument(record, content) {
  const yaml = (s) => `'${String(s ?? '').replace(/'/g, "''")}'`
  const list = (arr) => (Array.isArray(arr) && arr.length ? arr.map((p) => `  - ${yaml(p)}`).join('\n') : '  []')
  return [
    '---',
    `id: ${yaml(record.id)}`,
    `title: ${yaml(record.title)}`,
    `description: ${yaml(record.description)}`,
    `status: ${yaml(record.status)}`,
    `created_at: ${yaml(record.createdAt)}`,
    `updated_at: ${yaml(record.updatedAt)}`,
    `content_hash: ${yaml(record.contentHash)}`,
    'source_paths:',
    list(record.sourcePaths),
    'session_ids:',
    list(record.sessionIds),
    'memory_body_ids:',
    list(record.memoryBodyIds),
    '---',
    '',
    String(content ?? '').trim(),
    '',
  ].join('\n')
}

/** 读取 dsh-mnemon runtime/memories.json */
export function readMnemonRuntime(mnemonRoot) {
  const p = join(mnemonRoot, 'runtime', 'memories.json')
  if (!existsSync(p)) return { version: 1, entries: [] }
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'))
    if (parsed && parsed.version === 1 && Array.isArray(parsed.entries)) return parsed
  } catch { /* 损坏按空处理 */ }
  return { version: 1, entries: [] }
}

/** 读取 dsh-mnemon documents/index.json */
export function readMnemonDocIndex(indexPath) {
  if (!existsSync(indexPath)) return { version: 1, documents: [] }
  try {
    const parsed = JSON.parse(readFileSync(indexPath, 'utf8'))
    if (parsed && parsed.version === 1 && Array.isArray(parsed.documents)) return parsed
  } catch { /* 损坏按空索引处理 */ }
  return { version: 1, documents: [] }
}

/**
 * 导入 Codex 记忆到 dsh-mnemon（支持 dryRun 预览）。
 * @param {object} args { codexHome?, dshHome?, mnemonRoot?, force?, dryRun?, ledgerDir? }
 */
export async function importMemoryToMnemon(args = {}) {
  const codexHome = resolveCodexHome(args.codexHome)
  const dshHome = resolveDshHome(args.dshHome)
  const root = resolveMnemonRoot(args.mnemonRoot)
  const dryRun = args.dryRun === true
  const items = []
  const warnings = []
  const ledgerDir = args.ledgerDir

  // 1) 源资产：优先已迁移副本（$DSH_HOME/memories/codex/），其次 Codex 源目录（memories / memories_v2）
  const migratedDir = join(dshHome, 'memories', 'codex')
  const candidates = [migratedDir, join(codexHome, 'memories'), join(codexHome, 'memories_v2')]
  const sourceDir = candidates.find((d) => existsSync(d))
  if (!sourceDir) {
    return makeReport({
      ok: false,
      error: `未找到记忆资产目录（已检查：${candidates.join(' / ')}）`,
      items,
      warnings: [`未找到记忆资产目录（已迁移: ${migratedDir} / 源: ${join(codexHome, 'memories')}）`],
    })
  }
  const summaryPath = join(sourceDir, 'memory_summary.md')
  if (!existsSync(summaryPath)) {
    warnings.push('memory_summary.md 缺失：Runtime 提炼跳过，仅导入 Documents')
  }

  // 2) Runtime 层
  const runtimeItems = []
  if (existsSync(summaryPath)) {
    const { user, memory } = parseMemorySummaryForMnemon(readFileSync(summaryPath, 'utf8'))
    const userTrim = trimMnemonEntries(user, MNEMON_RUNTIME_LIMITS.user - 128)
    const memTrim = trimMnemonEntries(memory, MNEMON_RUNTIME_LIMITS.memory - 128)
    const now = new Date().toISOString()
    const existing = readMnemonRuntime(root)
    const seen = new Set(existing.entries.map((e) => e.target + '::' + e.content))
    const added = []
    for (const content of userTrim) {
      if (seen.has('user::' + content)) continue
      added.push({ content, created_at: now, updated_at: now, target: 'user', importance: 'normal' })
    }
    for (const content of memTrim) {
      if (seen.has('memory::' + content)) continue
      added.push({ content, created_at: now, updated_at: now, target: 'memory', importance: 'normal' })
    }
    const targetPath = join(root, 'runtime', 'memories.json')
    if (!dryRun && added.length > 0) {
      mkdirSync(join(root, 'runtime'), { recursive: true })
      writeFileSync(targetPath, JSON.stringify({ version: 1, entries: [...existing.entries, ...added] }, null, 2) + '\n', 'utf8')
      if (ledgerDir) appendLedger(ledgerDir, { tool: 'codex2dsh_import_memory', source: summaryPath, target: targetPath, status: 'migrated' })
    }
    const userAdd = added.filter((e) => e.target === 'user').length
    const memAdd = added.filter((e) => e.target === 'memory').length
    runtimeItems.push({
      kind: 'memory',
      name: 'runtime/memories.json',
      status: added.length > 0 ? (dryRun ? 'previewed' : 'migrated') : 'skipped',
      target: targetPath,
      note: `user 条目 ${userAdd}（提炼 ${user.length} → 裁剪 ${userTrim.length}）、memory 条目 ${memAdd}（提炼 ${memory.length} → 裁剪 ${memTrim.length}）${added.length === 0 ? '；均已存在，幂等跳过' : ''}`,
    })
  } else {
    runtimeItems.push({ kind: 'memory', name: 'runtime/memories.json', status: 'skipped', note: '无 memory_summary.md，跳过 Runtime 导入' })
  }

  // 3) Documents 层（三份完整原文）
  const docItems = []
  const docIndexPath = join(root, 'documents', 'index.json')
  const activeDir = join(root, 'documents', 'active')
  const index = readMnemonDocIndex(docIndexPath)
  let indexMutated = false
  for (const [fileName, title] of Object.entries(MNEMON_DOC_TITLES)) {
    const src = join(sourceDir, fileName)
    if (!existsSync(src)) {
      docItems.push({ kind: 'memory', name: fileName, status: 'skipped', note: '源文件不存在' })
      continue
    }
    const existingDoc = index.documents.find((d) => d.title === title)
    const content = readFileSync(src, 'utf8').trim()
    const id = existingDoc ? existingDoc.id : randomUUID()
    const now = new Date().toISOString()
    const record = {
      id,
      title,
      description: `codex2dsh 导入的 Codex 记忆资产（${fileName}，来源 ${src}）`,
      status: 'active',
      filename: existingDoc ? existingDoc.filename : `codex2dsh-${fileName.replace(/\W+/g, '-')}-${id.slice(0, 8)}.md`,
      relativePath: '',
      sourcePaths: [src],
      sessionIds: [],
      createdAt: existingDoc ? existingDoc.createdAt : now,
      updatedAt: now,
      lastAccessedAt: now,
      revision: existingDoc ? existingDoc.revision + 1 : 1,
      contentHash: createHash('sha256').update(content).digest('hex'),
      sizeBytes: 0,
      memoryBodyIds: [],
    }
    record.relativePath = `documents/active/${record.filename}`
    const rendered = renderMnemonDocument(record, content)
    record.sizeBytes = Buffer.byteLength(rendered, 'utf8')

    if (existingDoc && !args.force) {
      docItems.push({ kind: 'memory', name: fileName, status: 'skipped', note: `文档已存在（${existingDoc.filename}）；勾选 force 可覆盖` })
      continue
    }
    const docTarget = join(activeDir, record.filename)
    if (dryRun) {
      docItems.push({ kind: 'memory', name: fileName, status: 'previewed', target: docTarget, note: `将导入 ${record.relativePath}（${record.sizeBytes} bytes）` })
      continue
    }
    mkdirSync(activeDir, { recursive: true })
    writeFileSync(docTarget, rendered, 'utf8')
    if (existingDoc) {
      index.documents = index.documents.map((d) => (d.id === id ? record : d))
    } else {
      index.documents.push(record)
    }
    indexMutated = true
    if (ledgerDir) appendLedger(ledgerDir, { tool: 'codex2dsh_import_memory', source: src, target: docTarget, status: 'migrated' })
    docItems.push({ kind: 'memory', name: fileName, status: 'migrated', target: docTarget, note: `已导入 ${record.relativePath}（${record.sizeBytes} bytes）` })
  }
  if (!dryRun && indexMutated && index.documents.length > 0) {
    mkdirSync(join(root, 'documents'), { recursive: true })
    writeFileSync(docIndexPath, JSON.stringify(index, null, 2) + '\n', 'utf8')
  }

  items.push(...runtimeItems, ...docItems)
  if (!args.mnemonRoot && !existsSync(root)) {
    warnings.push(`dsh-mnemon 存储根 ${root} 尚不存在：若使用 dsh-mnemon 请先安装插件并完成首启`)
  }
  return makeReport({ items, warnings, previewed: dryRun, ledgerPath: ledgerDir })
}
