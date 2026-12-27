import { app, BrowserWindow, dialog, shell } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { FILE_LIMITS, FILE_TYPES, fmtSize } from '@shared/attachments'
import type { Attachment, ExpiredFile, PendingFile } from '@shared/types'
import { getDataDir } from './storage'

/**
 * 随提问发送的文件：发送时复制到 data/files/<会话 ID>/，提问中只记文件信息。
 * 删除会话时整个文件夹一起删除（见 storage.deleteSession）。
 */
const SESSION_ID_RE = /^[A-Za-z0-9_-]+$/
const FILE_ID_RE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9]+)?$/

export function sessionFilesDir(sessionId: string): string {
  if (!SESSION_ID_RE.test(sessionId)) throw new Error(`非法会话 ID: ${sessionId}`)
  return join(getDataDir(), 'files', sessionId)
}

/** 把一个会话中随提问发送的文件复制给另一个会话（没有时不做任何事） */
export async function copySessionFiles(from: string, to: string): Promise<void> {
  const dir = sessionFilesDir(from)
  if (existsSync(dir)) await fs.cp(dir, sessionFilesDir(to), { recursive: true })
}

function filePath(sessionId: string, id: string): string {
  if (!FILE_ID_RE.test(id)) throw new Error(`非法文件 ID: ${id}`)
  return join(sessionFilesDir(sessionId), id)
}

/** 内容是否为 UTF-8 文本（不含 NUL 字符） */
function isText(buf: Buffer): boolean {
  if (buf.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return true
  } catch {
    return false
  }
}

/** 判断文件类别；不支持或过大时抛出说明 */
async function classify(path: string): Promise<PendingFile> {
  const name = basename(path)
  const stat = await fs.stat(path)
  if (!stat.isFile()) throw new Error(`「${name}」不是文件`)
  const ext = extname(name).slice(1).toLowerCase()
  const known = FILE_TYPES[ext]
  if (known) {
    if (stat.size > FILE_LIMITS[known.kind]) {
      throw new Error(`「${name}」（${fmtSize(stat.size)}）超过 ${fmtSize(FILE_LIMITS[known.kind])} 的上限`)
    }
    return { path, name, size: stat.size, ...known }
  }
  if (stat.size > FILE_LIMITS.text) {
    throw new Error(
      `「${name}」（${fmtSize(stat.size)}）不是支持的文件类型，或作为文本文件超过 ${fmtSize(FILE_LIMITS.text)} 的上限`
    )
  }
  if (!isText(await fs.readFile(path))) throw new Error(`「${name}」不是支持的文件类型`)
  return { path, name, size: stat.size, mimeType: 'text/plain', kind: 'text' }
}

/** 选择过的文件路径：只允许打开这些（发送前预览） */
const picked = new Set<string>()

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory()
  } catch {
    return false
  }
}

/** 检查一组文件，可以发送的记为选择过的文件 */
async function addPaths(paths: string[]): Promise<{ files: PendingFile[]; errors: string[] }> {
  const files: PendingFile[] = []
  const errors: string[] = []
  for (const p of paths) {
    try {
      files.push(await classify(p))
      picked.add(p)
    } catch (e) {
      errors.push((e as Error).message)
    }
  }
  return { files, errors }
}

/** 从程序外拖入发送框的文件 */
export async function addDroppedFiles(paths: string[]): Promise<{ files: PendingFile[]; errors: string[] }> {
  return addPaths(paths)
}

/**
 * 选择要发送的文件。defaultDir：打开时显示的文件夹（上次选择文件的位置，不存在时由系统决定）；
 * 返回的 dir 为这次选择的文件所在的文件夹（取消时为 null）
 */
export async function pickFiles(
  win: BrowserWindow | null,
  defaultDir?: string
): Promise<{ files: PendingFile[]; errors: string[]; dir: string | null }> {
  const opts: Electron.OpenDialogOptions = { title: '选择要发送的文件', properties: ['openFile', 'multiSelections'] }
  if (defaultDir && (await isDir(defaultDir))) opts.defaultPath = defaultDir
  // 环境变量 SAS_TEST_PICK_FILES（以 | 分隔的路径）代替选择对话框，仅用于测试
  const test = process.env['SAS_TEST_PICK_FILES']
  const { canceled, filePaths } = test
    ? { canceled: false, filePaths: test.split('|') }
    : win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts)
  if (canceled || !filePaths.length) return { files: [], errors: [], dir: null }
  return { ...(await addPaths(filePaths)), dir: dirname(filePaths[0]) }
}

/** 发送时把文件复制到会话的文件夹（重新检查类别和大小） */
export async function importFiles(sessionId: string, pending: PendingFile[]): Promise<Attachment[]> {
  const dir = sessionFilesDir(sessionId)
  await fs.mkdir(dir, { recursive: true })
  const out: Attachment[] = []
  for (const p of pending) {
    let f: PendingFile
    try {
      f = await classify(p.path)
    } catch (e) {
      throw new Error(`无法读取「${p.name}」：${(e as Error).message}`)
    }
    const ext = extname(f.name)
      .slice(1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
    const id = randomUUID() + (ext ? `.${ext}` : '')
    const data = await fs.readFile(f.path)
    await fs.writeFile(join(dir, id), data)
    out.push({
      id,
      name: f.name,
      mimeType: f.mimeType,
      size: data.length,
      kind: f.kind,
      source: f.path,
      sha256: sha256(data)
    })
  }
  return out
}

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

/** 保存的副本是否还在、原文件与发送时相比是否有变化 */
export async function localState(sessionId: string, att: Attachment): Promise<Omit<ExpiredFile, 'id' | 'name'>> {
  const stored = await readAttachment(sessionId, att.id)
  if (!att.source) return { stored: !!stored, source: 'unknown' }
  let current: Buffer
  try {
    current = await fs.readFile(att.source)
  } catch {
    return { stored: !!stored, source: 'deleted' }
  }
  const original = att.sha256 ?? (stored ? sha256(stored) : null)
  // 副本已丢失且没有记录内容的 SHA-256：无从比较，只能按已修改处理
  if (!original) return { stored: false, source: 'modified' }
  return { stored: !!stored, source: sha256(current) === original ? 'same' : 'modified' }
}

/** 用原文件当前的内容替换保存的副本（重传修改后的版本），返回更新后的文件信息 */
export async function updateFromSource(sessionId: string, att: Attachment): Promise<Attachment> {
  if (!att.source) throw new Error(`「${att.name}」没有记录原文件的位置`)
  let f: PendingFile
  try {
    f = await classify(att.source)
  } catch (e) {
    throw new Error(`无法读取「${att.name}」的原文件：${(e as Error).message}`)
  }
  if (f.kind !== att.kind) throw new Error(`「${att.name}」的原文件已不是同一类文件`)
  const data = await fs.readFile(att.source)
  await fs.mkdir(sessionFilesDir(sessionId), { recursive: true })
  await fs.writeFile(filePath(sessionId, att.id), data)
  return { ...att, size: data.length, sha256: sha256(data) }
}

/** 读取已保存的文件；文件已丢失时返回 null */
export async function readAttachment(sessionId: string, id: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(filePath(sessionId, id))
  } catch {
    return null
  }
}

export async function deleteFiles(sessionId: string, ids: string[]): Promise<void> {
  for (const id of ids) await fs.rm(filePath(sessionId, id), { force: true })
}

/** 用系统默认程序打开选好、尚未发送的文件（原文件） */
export async function openPicked(path: string): Promise<void> {
  if (!picked.has(path)) throw new Error('只能打开选择过的文件')
  const err = await shell.openPath(path)
  if (err) throw new Error(err)
}

/** 用系统默认程序打开：先复制到临时文件夹并恢复原文件名 */
export async function openFile(sessionId: string, id: string, name: string): Promise<void> {
  const dir = join(app.getPath('temp'), 'Simple AI Studio', randomUUID())
  await fs.mkdir(dir, { recursive: true })
  const safe = basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || id
  const target = join(dir, safe)
  await fs.copyFile(filePath(sessionId, id), target)
  const err = await shell.openPath(target)
  if (err) throw new Error(err)
}
