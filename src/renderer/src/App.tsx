import { useEffect, useRef } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { createSession, setSidebarWidth, useApp } from './store/appStore'
import { useUi } from './store/uiStore'
import Sidebar from './components/Sidebar/Sidebar'
import TabBar from './components/Tabs/TabBar'
import ChatView from './components/Chat/ChatView'
import TrashModal from './components/Trash/TrashModal'
import SettingsModal from './components/Settings/SettingsModal'
import ContextMenu from './components/common/ContextMenu'
import Dialog from './components/common/Dialog'
import Toast from './components/common/Toast'

function useAppearance(): void {
  const theme = useApp((s) => s.settings.appearance.theme)
  const fontSize = useApp((s) => s.settings.appearance.fontSize)
  const ready = useApp((s) => s.ready)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      if (ready) void window.api.setTitleBar({ fontSize, dark })
    }
    apply()
    if (ready) void window.api.setNativeTheme(theme)
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme, fontSize, ready])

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
  const activeTab = useApp((s) => s.settings.ui.activeTab)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const trashOpen = useUi((s) => s.trashOpen)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        void createSession()
      } else if (e.ctrlKey && e.key === ',') {
        e.preventDefault()
        useUi.getState().openSettings()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!ready) return <div className="app-loading" />

  return (
    <div className="app">
      <aside className="sidebar" style={{ width: sidebarWidth }}>
        <Sidebar />
      </aside>
      <Resizer />
      <main className="main">
        <TabBar />
        <div className="main-body">
          {activeTab ? <ChatView key={activeTab} sessionId={activeTab} /> : <Welcome />}
        </div>
      </main>
      {settingsOpen && <SettingsModal />}
      {trashOpen && <TrashModal />}
      <ContextMenu />
      <Dialog />
      <Toast />
    </div>
  )
}
