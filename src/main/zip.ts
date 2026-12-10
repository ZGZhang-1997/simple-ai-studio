import { inflateRawSync } from 'node:zlib'

/**
 * 读出 zip 中名称满足 filter 的文件。
 * 只支持常见的不压缩和 deflate 压缩，不支持 zip64、加密和分卷；无法读取时抛出错误。
 */
export function readZip(buf: Buffer, filter: (name: string) => boolean): Map<string, Buffer> {
  const bad = (): never => {
    throw new Error('不是有效的 zip 文件，或文件已损坏')
  }
  // 结尾的目录记录：最后 22 字节起往前找（其后可能有最长 65535 字节的注释）
  let end = -1
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 0xffff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) bad()
  const count = buf.readUInt16LE(end + 10)
  let p = buf.readUInt32LE(end + 16)
  const out = new Map<string, Buffer>()
  try {
    for (let k = 0; k < count; k++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) bad()
      const flags = buf.readUInt16LE(p + 8)
      const method = buf.readUInt16LE(p + 10)
      const size = buf.readUInt32LE(p + 20)
      const nameLen = buf.readUInt16LE(p + 28)
      const extraLen = buf.readUInt16LE(p + 30)
      const commentLen = buf.readUInt16LE(p + 32)
      const local = buf.readUInt32LE(p + 42)
      const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
      p += 46 + nameLen + extraLen + commentLen
      if (name.endsWith('/') || !filter(name)) continue
      if (flags & 1) throw new Error('不支持加密的 zip 文件')
      if (size === 0xffffffff || local === 0xffffffff) throw new Error('不支持这么大的 zip 文件')
      if (buf.readUInt32LE(local) !== 0x04034b50) bad()
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      if (start + size > buf.length) bad()
      const data = buf.subarray(start, start + size)
      if (method === 0) out.set(name, Buffer.from(data))
      else if (method === 8) out.set(name, inflateRawSync(data))
      else throw new Error('不支持这种压缩方式的 zip 文件')
    }
  } catch (e) {
    if (e instanceof RangeError || (e as { code?: string }).code?.startsWith('Z_')) bad()
    throw e
  }
  return out
}
