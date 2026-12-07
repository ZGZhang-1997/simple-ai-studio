import { app, safeStorage } from 'electron'
import { promises as fs, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeSettings, normalizeTree } from '@shared/defaults'
import type { SessionData, Settings, Tree } from '@shared/types'
import { runMigrations } from './migrations'

/**
 * 会话与设置存放在 <程序文件夹>\UserData\data\ 下（见 paths.ts）。
 * 发布的压缩包不含 UserData，解压覆盖更新不会影响这些文件。
 */
export function getDataDir(): string {
  return join(app.getPath('userData'), 'data')
}
const sessionsDir = (): string => join(getDataDir(), 'sessions')
const settingsPath = (): string => join(getDataDir(), 'settings.json')
const treePath = (): string => join(getDataDir(), 'tree.json')
const SESSION_ID_RE = /^[A-Za-z0-9_-]+$/

function sessionPath(id: string): string {
  if (!SESSION_ID_RE.test(id)) throw new Error(`非法会话 ID: ${id}`)
  return join(sessionsDir(), `${id}.json`)
}

export function ensureDataDirs(): void {
  mkdirSync(sessionsDir(), { recursive: true })
}

// ---------- 原子写入（同一文件串行化） ----------
const writeChains = new Map<string, Promise<void>>()

export function writeJsonAtomic(path: string, data: unknown): Promise<void> {
  const prev = writeChains.get(path) ?? Promise.resolve()
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      const tmp = `${path}.tmp`
      await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
      await fs.rename(tmp, path)
    })
  writeChains.set(path, next)
  void next.finally(() => {
    if (writeChains.get(path) === next) writeChains.delete(path)
  })
  return next
}

export async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8')) as T
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      // 如果上次写入在 rename 前中断，尝试从 .tmp 恢复
      if (existsSync(`${path}.tmp`)) {
        try {
          return JSON.parse(await fs.readFile(`${path}.tmp`, 'utf8')) as T
        } catch {
          return null
        }
      }
      return null
    }
    if (e instanceof SyntaxError) {
      // 文件损坏：保留一份副本以便排查，然后按空数据处理
      await fs.copyFile(path, `${path}.corrupt-${Date.now()}`).catch(() => undefined)
      return null
    }
    throw e
  }
}

// ---------- API Key 加密 ----------
interface StoredProvider {
  apiKey?: string
  apiKeyEnc?: string
  [k: string]: unknown
}

/**
 * 各服务商在磁盘上的密文及其对应的明文：Key 未变化时原样写回，不重复加密。
 * 解密失败时 key 为 ''（与界面上显示的空值一致），因此保存其他设置不会丢掉原密文。
 * key 为 null 表示密文需要更新，下次保存时重新加密。
 */
const storedKeys = new Map<string, { enc: string; key: string | null }>()

/** 只保存密文，绝不写入明文；加密失败时保留磁盘上原有的密文 */
async function encryptKey(id: string, key: string): Promise<{ enc?: string; failed?: boolean }> {
  const stored = storedKeys.get(id)
  if (stored?.key === key) return { enc: stored.enc }
  if (!key) {
    storedKeys.delete(id)
    return {}
  }
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('系统加密不可用')
    const enc = (await safeStorage.encryptStringAsync(key)).toString('base64')
    storedKeys.set(id, { enc, key })
    return { enc }
  } catch {
    return { enc: stored?.enc, failed: true }
  }
}

async function decryptKey(id: string, p: StoredProvider): Promise<string> {
  if (!p.apiKeyEnc) {
    storedKeys.delete(id)
    return p.apiKey ?? ''
  }
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(p.apiKeyEnc, 'base64'))
    storedKeys.set(id, { enc: p.apiKeyEnc, key: shouldReEncrypt ? null : result })
    return result
  } catch {
    storedKeys.set(id, { enc: p.apiKeyEnc, key: '' })
    return ''
  }
}

// ---------- 设置 ----------
export async function loadSettings(): Promise<Settings> {
  const raw = await readJson<{ providers?: Record<string, StoredProvider> }>(settingsPath())
  if (raw?.providers) {
    for (const [id, p] of Object.entries(raw.providers)) {
      p.apiKey = await decryptKey(id, p)
      delete p.apiKeyEnc
    }
  }
  return normalizeSettings(raw)
}

async function toStoredSettings(settings: Settings): Promise<{ stored: unknown; keysSaved: boolean }> {
  const providers: Record<string, StoredProvider> = {}
  let keysSaved = true
  for (const [id, p] of Object.entries(settings.providers)) {
    const { apiKey, ...rest } = p
    const { enc, failed } = await encryptKey(id, apiKey)
    if (failed) keysSaved = false
    providers[id] = { ...rest, ...(enc ? { apiKeyEnc: enc } : { apiKey: '' }) }
  }
  return { stored: { ...settings, providers }, keysSaved }
}

// 串行化：保证多次保存按调用顺序落盘
let settingsChain: Promise<unknown> = Promise.resolve()
/** 返回 false 表示有 API Key 加密失败、未能保存（其余设置已保存） */
export function saveSettings(settings: Settings): Promise<boolean> {
  const next = settingsChain
    .catch(() => undefined)
    .then(async () => {
      const { stored, keysSaved } = await toStoredSettings(settings)
      await writeJsonAtomic(settingsPath(), stored)
      return keysSaved
    })
  settingsChain = next
  return next
}

// ---------- 目录树 ----------
export async function loadTree(): Promise<Tree> {
  return normalizeTree(await readJson(treePath()))
}

export function saveTree(tree: Tree): Promise<void> {
  return writeJsonAtomic(treePath(), tree)
}

// ---------- 会话 ----------
export async function loadSession(id: string): Promise<SessionData | null> {
  const data = await readJson<SessionData>(sessionPath(id))
  if (!data) return null
  // 程序在生成过程中退出：把未完成的回复标记为已停止
  for (const t of data.turns ?? []) {
    if (t.model.status === 'streaming') t.model.status = 'stopped'
  }
  return data
}

export function saveSession(data: SessionData): Promise<void> {
  return writeJsonAtomic(sessionPath(data.id), data)
}

export async function deleteSession(id: string): Promise<void> {
  const path = sessionPath(id)
  // 等待进行中的写入完成，否则文件会在删除后又被写回
  await writeChains.get(path)?.catch(() => undefined)
  await fs.rm(path, { force: true })
  // 随提问发送的文件
  await fs.rm(join(getDataDir(), 'files', id), { recursive: true, force: true })
}

export async function listSessionIds(): Promise<string[]> {
  try {
    const files = await fs.readdir(sessionsDir())
    return files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
  } catch {
    return []
  }
}

// ---------- 备份 ----------
export async function backupDataDir(reason: string): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dest = join(app.getPath('userData'), 'backups', `${stamp}-${reason}`)
  await fs.mkdir(dest, { recursive: true })
  await fs.cp(getDataDir(), dest, { recursive: true })
  return dest
}

export async function initStorage(): Promise<void> {
  ensureDataDirs()
  await runMigrations()
}
