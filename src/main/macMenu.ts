import { app, BrowserWindow, ipcMain, Menu, type MenuItemConstructorOptions } from 'electron'
import type { AppMenuCommand, MacMenuAction } from '../shared/platform'
import { IS_MAC } from './platform'

const APP_NAME = 'Simple AI Studio'

const sendToPage = (cmd: AppMenuCommand): void => {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send('app:menu', cmd)
}

/**
 * macOS 的应用菜单（显示在屏幕顶部的菜单栏）：只保留必需的项。
 * 没有菜单时 ⌘C / ⌘V / ⌘Z / ⌘Q 等快捷键都不起作用。
 * 不放「关闭窗口」（⌘W），以免误关整个程序。
 */
export function setupMacMenu(): void {
  if (IS_MAC) {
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

  // 窗口顶部这一条中的菜单（页面绘制），操作与上面的菜单相同
  ipcMain.on('mac:menu', (e, action: MacMenuAction) => {
    const wc = e.sender
    const win = BrowserWindow.fromWebContents(wc)
    switch (action) {
      case 'undo':
      case 'redo':
      case 'cut':
      case 'copy':
      case 'paste':
      case 'selectAll':
        wc[action]()
        break
      case 'minimize':
        win?.minimize()
        break
      case 'zoom':
        if (win) {
          if (win.isMaximized()) win.unmaximize()
          else win.maximize()
        }
        break
      case 'fullscreen':
        win?.setFullScreen(!win.isFullScreen())
        break
      case 'quit':
        app.quit()
        break
      case 'about':
        app.showAboutPanel()
        break
      case 'hide':
        if (IS_MAC) app.hide()
        break
      case 'hideOthers':
        if (IS_MAC) Menu.sendActionToFirstResponder('hideOtherApplications:')
        break
    }
  })
}
