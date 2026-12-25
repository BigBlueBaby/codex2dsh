// lib/ledger.mjs —— 迁移台账（$DSH_HOME/codex2dsh/ledger.json）
//
// 每条记录：{ ts, tool, source, sourceFingerprint, target, status, maskedCount }
// 修复：
//   1. 不覆盖调用方显式传入的 sourceFingerprint；
//   2. 当 source 为可读文件时对文件内容计算 SHA-256（不再只对路径字符串哈希）；
//   3. 提供 readLedgerSafe 防止损坏台账导致状态页/体检崩溃。

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256 } from './report.mjs'

/** 读取台账；不存在返回空数组；损坏时抛错 */
export function readLedger(ledgerDir) {
  const file = join(ledgerDir, 'ledger.json')
  if (!existsSync(file)) return []
  const raw = readFileSync(file, 'utf8')
  const doc = JSON.parse(raw)
  return Array.isArray(doc) ? doc : []
}

/** 容错读取台账：文件损坏时返回 { entries: [], corrupted: true, error } 而不崩溃 */
export function readLedgerSafe(ledgerDir) {
  try {
    return { entries: readLedger(ledgerDir), corrupted: false, error: null }
  } catch (err) {
    return { entries: [], corrupted: true, error: String((err && err.message) || err) }
  }
}

/** 幂等键查询：存在同 (tool, source, fingerprint) 记录则返回该记录 */
export function findLedgerEntry(ledgerDir, { tool, source, fingerprint }) {
  const entries = readLedger(ledgerDir)
  return entries.find(
    (e) => e.tool === tool && e.source === source && e.sourceFingerprint === fingerprint,
  )
}

/** 推导源指纹：优先显式值 → 源文件实际内容 SHA-256 → 路径字符串哈希兜底 */
function resolveSourceFingerprint(entry) {
  if (entry.sourceFingerprint) return entry.sourceFingerprint
  if (!entry.source) return undefined
  try {
    if (existsSync(entry.source) && statSync(entry.source).isFile()) {
      return sha256(readFileSync(entry.source))
    }
  } catch {
    /* 源不可读时退回路径哈希 */
  }
  return sha256(entry.source)
}

/** 追加一条台账记录（原子写；损坏台账自动备份后再建新账） */
export function appendLedger(ledgerDir, entry) {
  const dir = ledgerDir
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'ledger.json')
  let entries = []
  if (existsSync(file)) {
    try {
      entries = readLedger(ledgerDir)
    } catch {
      const bak = join(dir, `ledger.corrupt-${Date.now()}.json`)
      try { renameSync(file, bak) } catch { /* 忽略备份失败 */ }
      entries = []
    }
  }
  const sourceFingerprint = resolveSourceFingerprint(entry)
  entries.push({
    ts: new Date().toISOString(),
    ...entry,
    ...(sourceFingerprint ? { sourceFingerprint } : {}),
  })
  const tmp = join(dir, `.ledger-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}.tmp`)
  writeFileSync(tmp, JSON.stringify(entries, null, 2), 'utf8')
  renameSync(tmp, file)
  return entries.length
}

/** 便捷：源文件指纹（不存在返回 null） */
export function fingerprintOf(sourcePath, readFile = readFileSync) {
  try {
    return sha256(readFile(sourcePath, 'utf8'))
  } catch {
    return null
  }
}
