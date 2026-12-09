import { app, dialog } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const APP_NAME = 'Simple AI Studio'

/**
 * Windows 便携版：所有数据（会话、设置、备份、浏览器缓存）都放在程序所在文件夹的 UserData 下，
 * 不使用 %APPDATA%。发布的压缩包不含 UserData，解压覆盖旧文件夹即可更新且不丢数据。
 *   - 打包后（Windows）：<exe 所在文件夹>\UserData
 *   - 打包后（macOS）：~/Library/Application Support/Simple AI Studio（程序包内不可写，更新时整个替换）
 *   - 开发时：<项目>\dev-data
 *   - 环境变量 SAS_USER_DATA 可指定其他目录（仅用于测试）
 */
function resolveUserData(): string {
  if (process.env['SAS_USER_DATA']) return process.env['SAS_USER_DATA']
  if (app.isPackaged && process.platform === 'darwin') return join(app.getPath('appData'), APP_NAME)
  if (app.isPackaged) return join(dirname(process.execPath), 'UserData')
  return join(app.getAppPath(), 'dev-data')
}

/** 设置数据目录；目录不可写时提示并返回 false */
export function setupPaths(): boolean {
  app.setName(APP_NAME)
  const dir = resolveUserData()
  try {
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, '.write-test')
    writeFileSync(probe, '')
    rmSync(probe)
  } catch (e) {
    dialog.showErrorBox(
      '无法写入数据',
      `程序需要把会话保存在自己的文件夹中，但该位置不可写：\n${dir}\n\n请把整个程序文件夹移到桌面、文档等可写的位置后再运行。\n\n${(e as Error).message}`
    )
    return false
  }
  app.setPath('userData', dir)
  if (process.platform === 'win32') app.setAppUserModelId('com.simpleaistudio.app')
  return true
}
