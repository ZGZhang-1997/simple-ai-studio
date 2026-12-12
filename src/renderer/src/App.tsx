import { useEffect, useRef } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { createSession, setSidebarWidth, useApp } from './store/appStore'
import { useUi } from './store/uiStore'
import { checkForUpdate } from './store/updateStore'
import Sidebar, { SidebarRail } from './components/Sidebar/Sidebar'
import TabBar from './components/Tabs/TabBar'
import ChatView from './components/Chat/ChatView'
import TrashModal from './components/Trash/TrashModal'
import SettingsModal from './components/Settings/SettingsModal'
import ContextMenu from './components/common/ContextMenu'
import Dialog from './components/common/Dialog'
import Toast from './components/common/Toast'
import TooltipLayer from './components/common/Tooltip'

/** 应用主题和字号；小窗（native = false）不改标题栏和系统主题，由主窗口负责 */
export function useAppearance(native = true): void {
  const theme = useApp((s) => s.settings.appearance.theme)
  const fontSize = useApp((s) => s.settings.appearance.fontSize)
  const ready = useApp((s) => s.ready)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      if (ready && native) void window.api.setTitleBar({ fontSize, dark })
    }
    apply()
    if (ready && native) void window.api.setNativeTheme(theme)
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme, fontSize, ready, native])

  useEffect(() => {
    document.documentElement.style.fontSize = `${fontSize}px`
  }, [fontSize])
}

function Resizer(): React.JSX.Element {
  const dragging = useRef(false)
  useEffect(() => {
    const move = (e: MouseEvent): void => {
      if (dragging.current) setSidebarWidth(e.clientX)
    }
    const up = (): void => {
      if (!dragging.current) return
      dragging.current = false
      document.body.classList.remove('resizing')
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  }, [])
  return (
    <div
      className="resizer"
      onMouseDown={(e) => {
        e.preventDefault()
        dragging.current = true
        document.body.classList.add('resizing')
      }}
    />
  )
}

function Welcome(): React.JSX.Element {
  return (
    <div className="welcome">
      <div className="welcome-title">Simple AI Studio</div>
      <div className="welcome-sub">从左侧选择一个会话，或新建一个会话开始聊天</div>
      <button className="btn btn-primary" onClick={() => void createSession()}>
        <MessageSquarePlus size="1.1em" /> 新建会话
      </button>
    </div>
  )
}

export default function App(): React.JSX.Element {
  useAppearance()
  const ready = useApp((s) => s.ready)
  const sidebarWidth = useApp((s) => s.settings.ui.sidebarWidth)
  const sidebarCollapsed = useApp((s) => s.settings.ui.sidebarCollapsed)
  const activeTab = useApp((s) => s.settings.ui.activeTab)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const trashOpen = useUi((s) => s.trashOpen)

  // 启动时检查一次更新（结果显示在 设置 → 关于）
  useEffect(() => void checkForUpdate(), [])
  // 从程序外拖入文件：默认不接受（也不让窗口打开这个文件）；打开了会话时由发送框在会话区接收
  useEffect(() => {
    const reject = (e: DragEvent): void => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'none'
    }
    window.addEventListener('dragover', reject, true)
    window.addEventListener('drop', reject, true)
    return () => {
      window.removeEventListener('dragover', reject, true)
      window.removeEventListener('drop', reject, true)
    }
  }, [])
  // macOS 菜单中的「设置…」（⌘,）
  useEffect(() => window.api.onAppMenu((cmd) => cmd === 'settings' && useUi.getState().openSettings()), [])
  // 全屏时 macOS 隐藏红黄绿按钮：不再为它们让出位置
  useEffect(
    () =>
      window.api.onFullScreen((full) => {
        useUi.setState({ fullScreen: full })
        document.documentElement.classList.toggle('fullscreen', full)
      }),
    []
  )

  if (!ready) return <div className="app-loading" />

  return (
    <div className="app">
      {sidebarCollapsed ? (
        <aside className="sidebar sidebar-rail">
          <SidebarRail />
        </aside>
      ) : (
        <>
          <aside className="sidebar" style={{ width: sidebarWidth }}>
            <Sidebar />
          </aside>
          <Resizer />
        </>
      )}
      <main className="main">
        <TabBar />
        <div className="main-body">{activeTab ? <ChatView key={activeTab} sessionId={activeTab} /> : <Welcome />}</div>
      </main>
      {settingsOpen && <SettingsModal />}
      {trashOpen && <TrashModal />}
      <ContextMenu />
      <Dialog />
      <Toast />
      <TooltipLayer />
    </div>
  )
}
