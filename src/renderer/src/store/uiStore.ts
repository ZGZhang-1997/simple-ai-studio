import { create } from 'zustand'

// ---------- 对话框（替代 Electron 中不可用的 window.prompt） ----------
export interface DialogRequest {
  kind: 'confirm' | 'prompt' | 'alert' | 'choice'
  title: string
  message?: string
  defaultValue?: string
  okText?: string
  /** 「取消」按钮的文字 */
  cancelText?: string
  danger?: boolean
  /** kind 为 choice 时的选项（另有「取消」）；primary 的选项获得焦点 */
  choices?: { label: string; value: string; primary?: boolean }[]
  resolve: (value: string | boolean | null) => void
}

// ---------- 右键菜单 ----------
export interface MenuItem {
  label?: string
  onClick?: () => void
  danger?: boolean
  disabled?: boolean
  separator?: boolean
  /** 子菜单：鼠标悬停时在右侧弹出（可多级） */
  children?: MenuItem[]
}

/** 侧边栏目录树中高亮选中的项 */
export interface TreeSelection {
  kind: 'session' | 'folder'
  id: string
}

interface UiState {
  selected: TreeSelection | null
  trashOpen: boolean
  select(sel: TreeSelection | null): void
  openTrash(): void
  closeTrash(): void
  dialog: DialogRequest | null
  menu: { x: number; y: number; items: MenuItem[] } | null
  toast: { text: string; id: number } | null
  settingsOpen: boolean
  /** 窗口是否全屏（macOS 全屏时没有红黄绿按钮） */
  fullScreen: boolean
  settingsPage: string
  /** 设置 → API配置 中选中的厂商；null 表示 lastParams 中的厂商 */
  settingsProvider: string | null
  renamingId: string | null
  setRenaming(id: string | null): void
  openMenu(x: number, y: number, items: MenuItem[]): void
  closeMenu(): void
  openSettings(page?: string): void
  closeSettings(): void
}

export const useUi = create<UiState>((set) => ({
  selected: null,
  trashOpen: false,
  select: (selected) => set({ selected }),
  openTrash: () => set({ trashOpen: true }),
  closeTrash: () => set({ trashOpen: false }),
  dialog: null,
  menu: null,
  toast: null,
  settingsOpen: false,
  fullScreen: false,
  settingsPage: 'provider',
  settingsProvider: null,
  renamingId: null,
  setRenaming: (id) => set({ renamingId: id }),
  openMenu: (x, y, items) => set({ menu: { x, y, items } }),
  closeMenu: () => set({ menu: null }),
  openSettings: (page) => set((s) => ({ settingsOpen: true, settingsPage: page ?? s.settingsPage })),
  closeSettings: () => set({ settingsOpen: false })
}))

/** 已有对话框打开时，之后的对话框排队，依次显示 */
const dialogQueue: (() => void)[] = []

function ask(req: Omit<DialogRequest, 'resolve'>): Promise<string | boolean | null> {
  return new Promise((resolve) => {
    const show = (): void =>
      useUi.setState({
        dialog: {
          ...req,
          resolve: (v) => {
            useUi.setState({ dialog: null })
            resolve(v)
            dialogQueue.shift()?.()
          }
        }
      })
    if (useUi.getState().dialog) dialogQueue.push(show)
    else show()
  })
}

export const confirmDialog = (
  title: string,
  message?: string,
  opts?: { okText?: string; cancelText?: string; danger?: boolean }
): Promise<boolean> => ask({ kind: 'confirm', title, message, ...opts }).then((v) => v === true)

export const promptDialog = (title: string, defaultValue = '', message?: string): Promise<string | null> =>
  ask({ kind: 'prompt', title, defaultValue, message }).then((v) => (typeof v === 'string' ? v : null))

/** 多个选项的对话框；取消时返回 null */
export const choiceDialog = (
  title: string,
  message: string,
  choices: { label: string; value: string; primary?: boolean }[]
): Promise<string | null> =>
  ask({ kind: 'choice', title, message, choices }).then((v) => (typeof v === 'string' ? v : null))

export const alertDialog = (title: string, message?: string, okText?: string): Promise<void> =>
  ask({ kind: 'alert', title, message, okText }).then(() => undefined)

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function showToast(text: string): void {
  clearTimeout(toastTimer)
  useUi.setState({ toast: { text, id: Date.now() } })
  toastTimer = setTimeout(() => useUi.setState({ toast: null }), 2200)
}
