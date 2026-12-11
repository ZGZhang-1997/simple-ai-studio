import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, MessageSquare, MessageSquareDashed, Plus, X } from 'lucide-react'
import { activateTab, closeTabs, createSession, moveTab, pinTab, revealSession, useApp } from '../../store/appStore'
import { useUi } from '../../store/uiStore'

let dragTab: string | null = null

function Tab({ id }: { id: string }): React.JSX.Element {
  const title = useApp((s) => s.tree.sessions.find((m) => m.id === id)?.title ?? '会话')
  const temporary = useApp((s) => !!s.tree.sessions.find((m) => m.id === id)?.temporary)
  const Icon = temporary ? MessageSquareDashed : MessageSquare
  const active = useApp((s) => s.settings.ui.activeTab === id)
  const streaming = useApp((s) => !!s.streams[id])
  const preview = useApp((s) => s.preview === id)
  const [over, setOver] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])

  return (
    <div
      ref={ref}
      className={`tab${active ? ' active' : ''}${preview ? ' preview' : ''}${over ? ' drop-before' : ''}`}
      title={preview ? `${title}（预览中，双击标签固定）` : title}
      // 双击：预览中的固定下来，并在左侧目录中定位这个会话（只展开它所在的文件夹及上级；不算「最近」栏中的那一行）
      onDoubleClick={() => {
        pinTab(id)
        revealSession(id)
        requestAnimationFrame(() =>
          document.querySelector(`.session-row[data-session="${id}"]`)?.scrollIntoView({ block: 'nearest' })
        )
      }}
      draggable
      onDragStart={(e) => {
        dragTab = id
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={() => (dragTab = null)}
      onDragOver={(e) => {
        if (!dragTab || dragTab === id) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (dragTab && dragTab !== id) {
          // 向右拖放到目标之后，向左拖放到目标之前（否则无法移到最后一个位置）
          const tabs = useApp.getState().settings.ui.openTabs
          const to = tabs.indexOf(id)
          moveTab(dragTab, tabs.indexOf(dragTab) < to ? (tabs[to + 1] ?? null) : id)
        }
        dragTab = null
      }}
      onMouseDown={(e) => {
        if (e.button === 0) activateTab(id)
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault()
          void closeTabs([id])
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        useUi.getState().openMenu(e.clientX, e.clientY, [{ label: '关闭', onClick: () => void closeTabs([id]) }])
      }}
    >
      {streaming ? <LoaderCircle className="tab-icon spin" size="0.95em" /> : <Icon className="tab-icon" size="0.95em" />}
      <span className="tab-title">{title}</span>
      <button
        className="tab-close"
        title="关闭"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          void closeTabs([id])
        }}
      >
        <X size="0.95em" />
      </button>
    </div>
  )
}

export default function TabBar(): React.JSX.Element {
  const tabs = useApp((s) => s.settings.ui.openTabs)
  const scrollRef = useRef<HTMLDivElement>(null)

  return (
    <div className="tabbar">
      <div
        ref={scrollRef}
        className="tabs-scroll"
        onWheel={(e) => {
          if (scrollRef.current && e.deltaY) scrollRef.current.scrollLeft += e.deltaY
        }}
        onDragOver={(e) => dragTab && e.preventDefault()}
        onDrop={(e) => {
          if (e.target !== e.currentTarget || !dragTab) return
          e.preventDefault()
          moveTab(dragTab, null)
          dragTab = null
        }}
      >
        {tabs.map((id) => (
          <Tab key={id} id={id} />
        ))}
      </div>
      <button className="tab-new" title="新建会话" onClick={() => void createSession()}>
        <Plus size="1.05em" />
      </button>
    </div>
  )
}
