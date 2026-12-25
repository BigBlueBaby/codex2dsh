// lib/sessionlog.mjs —— DSH & Codex 会话日志读取（支持多帧 zstd 与明文 JSONL）
//
// 兼容：
//   - DSH session.jsonl / session.jsonl.zstd / session.v4.jsonl.zstd
//   - Codex rollout-*.jsonl / rollout-*.jsonl.zst（0.179.0+ 默认压缩格式）
// 校验 4 字节完整 zstd magic（0xFD2FB528），不再仅凭首字节 0x28 猜测。

import { readFileSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'

export const ZSTD_MAGIC = 0xFD2FB528 // 4247762216 (LE: 28 B5 2F FD)
export const DSH_SESSION_LOG_RE = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/i

/** 判断文件名是否为 DSH 会话日志文件（兼容 v1..v4 与 .zstd/明文） */
export function isDshSessionLogFile(name) {
  return DSH_SESSION_LOG_RE.test(String(name ?? ''))
}

/** 判断 Buffer 头部是否匹配完整 4 字节 Zstd Magic */
export function isZstdBuffer(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 4 && buffer.readUInt32LE(0) === ZSTD_MAGIC
}

/**
 * 扫描 zstd 帧边界（对齐 DSH scanZstdFrames 算法），返回完整帧 [{start,end}]。
 * 末帧不完整时返回 { frames, tornStart }。
 * @param {Buffer} buffer
 * @param {number} [maxFrames]
 */
export function scanZstdFrames(buffer, maxFrames = Number.POSITIVE_INFINITY) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const start = offset
    if (buffer.length - offset < 4) return { frames, tornStart: start }
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) throw new Error(`invalid frame magic at byte ${offset}`)
    offset += 4
    if (offset === buffer.length) return { frames, tornStart: start }
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    if ((descriptor & 24) !== 0) throw new Error(`reserved frame-header bit at byte ${offset - 1}`)
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 32) !== 0
    const checksum = (descriptor & 4) !== 0
    const dictionaryFlag = descriptor & 3
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buffer.length - offset < remainingHeaderBytes) return { frames, tornStart: start }
    offset += remainingHeaderBytes
    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start }
      const blockHeader = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = (blockHeader >>> 1) & 3
      const blockSize = blockHeader >>> 3
      if (blockType === 3) throw new Error(`reserved block type at byte ${offset - 3}`)
      const payloadBytes = blockType === 1 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) return { frames, tornStart: start }
      offset += payloadBytes
      if (lastBlock) break
    }
    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start }
      offset += 4
    }
    frames.push({ start, end: offset })
    if (frames.length === maxFrames) return { frames }
  }
  return { frames }
}

/** 解压单帧或多帧 zstd Buffer 为 UTF-8 文本 */
export function decompressZstdMultiFrame(buf) {
  const { frames } = scanZstdFrames(buf)
  if (frames.length === 0) throw new Error('empty or invalid zstd stream')
  const parts = []
  for (const f of frames) {
    parts.push(zstdDecompressSync(buf.subarray(f.start, f.end)))
  }
  return Buffer.concat(parts).toString('utf8')
}

/** 读取 .jsonl / .jsonl.zst / .jsonl.zstd 文件为 UTF-8 明文（自动检测 4 字节 magic） */
export function readZstdOrPlainText(filePath) {
  const buf = readFileSync(filePath)
  if (isZstdBuffer(buf)) return decompressZstdMultiFrame(buf)
  return buf.toString('utf8')
}

/**
 * 读取一个 DSH 会话日志工件（session[.vN].jsonl[.zstd]），返回 { header, events }。
 * @param {string} path
 */
export function readSessionLog(path) {
  const buf = readFileSync(path)
  if (!isZstdBuffer(buf)) {
    return parseJsonlText(buf.toString('utf8'))
  }
  const { frames } = scanZstdFrames(buf)
  if (frames.length === 0) throw new Error('empty or header-less session log')
  const parts = []
  for (const f of frames) parts.push(zstdDecompressSync(buf.subarray(f.start, f.end)))
  return parseJsonlText(Buffer.concat(parts).toString('utf8'))
}

/** 解析 JSONL 文本：首行 = header，其余 = 事件（兼容 \r\n） */
function parseJsonlText(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length === 0) throw new Error('empty session log')
  const header = JSON.parse(lines[0])
  const events = lines.slice(1).map((l) => JSON.parse(l))
  return { header, events }
}
