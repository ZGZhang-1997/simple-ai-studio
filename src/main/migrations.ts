import { join } from 'node:path'
import { backupDataDir, getDataDir, readJson, writeJsonAtomic } from './storage'

/**
 * 数据结构版本。以后若数据格式发生不兼容变化：
 *   1. 把 CURRENT_SCHEMA_VERSION 加 1；
 *   2. 在 migrations 中添加 “从上一版本升级到该版本” 的函数。
 * 启动时会先自动备份整个数据目录到 backups/，再依次执行迁移，保证升级不丢数据。
 *
 * 只是新增字段时不需要迁移：加载时 normalizeSettings / normalizeTree 会自动补齐默认值。
 */
export const CURRENT_SCHEMA_VERSION = 1

const migrations: Record<number, () => Promise<void>> = {
  // 例：2: async () => { ...把版本 1 的数据转换为版本 2... }
}

interface Meta {
  schemaVersion: number
}

const metaPath = (): string => join(getDataDir(), 'meta.json')

export async function runMigrations(): Promise<void> {
  const meta = await readJson<Meta>(metaPath())
  const from = meta?.schemaVersion ?? (await isFreshInstall() ? CURRENT_SCHEMA_VERSION : 1)

  if (from > CURRENT_SCHEMA_VERSION) {
    // 数据来自更新的版本（用户回退了程序）。不做改动，尽量兼容读取。
    console.warn(`数据版本 ${from} 高于程序支持的版本 ${CURRENT_SCHEMA_VERSION}`)
    return
  }

  if (from < CURRENT_SCHEMA_VERSION) {
    await backupDataDir(`before-migrate-v${from}-to-v${CURRENT_SCHEMA_VERSION}`)
    for (let v = from + 1; v <= CURRENT_SCHEMA_VERSION; v++) {
      const m = migrations[v]
      if (m) await m()
      await writeJsonAtomic(metaPath(), { schemaVersion: v })
    }
  }

  if (!meta) await writeJsonAtomic(metaPath(), { schemaVersion: CURRENT_SCHEMA_VERSION })
}

async function isFreshInstall(): Promise<boolean> {
  const tree = await readJson(join(getDataDir(), 'tree.json'))
  const settings = await readJson(join(getDataDir(), 'settings.json'))
  return !tree && !settings
}
