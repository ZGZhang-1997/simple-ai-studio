import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import type { AppMenuCommand } from '../shared/platform'
import { getMainWindow } from './auxWindow'
import { IS_MAC } from './platform'

const APP_NAME = 'Simple AI Studio'

const sendToPage = (cmd: AppMenuCommand): void => {
  const win = BrowserWindow.getFocusedWindow() ?? getMainWindow()
  win?.webContents.send('app:menu', cmd)
}

/**
 * macOS 的应用菜单（显示在屏幕顶部的菜单栏）：只保留必需的项。
 * 没有菜单时 ⌘C / ⌘V / ⌘Z / ⌘Q 等快捷键都不起作用。
 * 不放「关闭窗口」（⌘W），以免误关整个程序。
 */
export function setupMacMenu(): void {
  if (!IS_MAC) return
  const template: MenuItemConstructorOptions[] = [
    {
      label: APP_NAME,
      submenu: [
        { role: 'about', label: `关于 ${APP_NAME}` },
        { type: 'separator' },
        { label: '设置…', accelerator: 'Command+,', click: () => sendToPage('settings') },
        { type: 'separator' },
        { role: 'hide', label: `隐藏 ${APP_NAME}` },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: `退出 ${APP_NAME}` }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '进入或退出全屏幕' }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
