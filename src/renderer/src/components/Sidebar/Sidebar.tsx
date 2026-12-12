import {
  FolderPlus,
  ListCollapse,
  MessageSquareDashed,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Trash2
} from 'lucide-react'
import {
  createFolder,
  createSession,
  cycleFolderLevels,
  newFolderParent,
  setSidebarCollapsed,
  useApp
} from '../../store/appStore'
import { UNCATEGORIZED_ID } from '@shared/types'
import { useUi } from '../../store/uiStore'
import { useMacLights } from '../../lib/platform'
import { useHasUpdate } from '../../store/updateStore'
import FolderTree from './FolderTree'

export default function Sidebar(): React.JSX.Element {
  const openSettings = useUi((s) => s.openSettings)
  const hasUpdate = useHasUpdate()
  const setRenaming = useUi((s) => s.setRenaming)
  const openTrash = useUi((s) => s.openTrash)
  const trashCount = useApp((s) => s.tree.trash.length)

  /** 选中（高亮）的文件夹；看不见（上级已折叠）时不算 */
  const selectedFolder = (): string | null => {
    const { selected } = useUi.getState()
    return newFolderParent(selected?.kind === 'folder' ? selected.id : null)
  }

  const onNewFolder = (): void => {
    setRenaming(createFolder(selectedFolder()))
  }

  return (
    <>
      <div className="sidebar-head">
        <span className="app-name">Simple AI Studio</span>
        <button className="icon-btn sidebar-toggle" title="隐藏侧边栏" onClick={() => setSidebarCollapsed(true)}>
          <PanelLeftClose size="1.1em" />
        </button>
      </div>
      <div className="sidebar-new">
        {/* 选中文件夹时建在其中，否则放入「未分类」（标签栏的 + 始终放入「未分类」） */}
        <button
          className="new-chat-btn"
          onClick={() => void createSession(selectedFolder() ?? UNCATEGORIZED_ID)}
          title="新建会话"
        >
          <MessageSquarePlus size="1.15em" />
          <span>新建会话</span>
        </button>
        <button
          className="new-chat-btn"
          onClick={() => void createSession(UNCATEGORIZED_ID, true)}
          title="新建临时会话"
        >
          <MessageSquareDashed size="1.15em" />
          <span>新建临时会话</span>
        </button>
      </div>
      <div className="explorer-head">
        <span>会话</span>
        <div className="explorer-tools">
          <button className="icon-btn" title="新建文件夹" onClick={onNewFolder}>
            <FolderPlus size="1.05em" />
          </button>
          <button className="icon-btn" title="将文件夹全部折叠，继续点击则逐层展开" onClick={cycleFolderLevels}>
            <ListCollapse size="1.05em" />
          </button>
        </div>
      </div>
      <FolderTree />
      <div className="sidebar-foot">
        <button className="foot-btn" onClick={openTrash} title="回收站">
          <Trash2 size="1.1em" />
          <span>回收站</span>
          {trashCount > 0 && <span className="foot-count">{trashCount}</span>}
        </button>
        <button className="foot-btn" onClick={() => openSettings()} title="设置">
          <Settings size="1.1em" />
          <span>设置</span>
          {hasUpdate && <span className="update-dot foot-dot" title="有新版本" />}
        </button>
      </div>
    </>
  )
}

/** 收起后的侧边栏：一列图标 */
export function SidebarRail(): React.JSX.Element {
  const openSettings = useUi((s) => s.openSettings)
  const hasUpdate = useHasUpdate()
  const openTrash = useUi((s) => s.openTrash)
  const trashCount = useApp((s) => s.tree.trash.length)
  // macOS：第一行被红黄绿按钮占用，「显示侧边栏」下移到下一组的最前
  const lights = useMacLights()
  const showSidebar = (
    <button className="icon-btn rail-btn" title="显示侧边栏" onClick={() => setSidebarCollapsed(false)}>
      <PanelLeftOpen size="1.15em" />
    </button>
  )
  return (
    <>
      <div className="rail-head">{!lights && showSidebar}</div>
      <div className="rail-group">
        {lights && showSidebar}
        <button className="icon-btn rail-btn" title="新建会话" onClick={() => void createSession()}>
          <MessageSquarePlus size="1.15em" />
        </button>
        <button
          className="icon-btn rail-btn"
          title="新建临时会话"
          onClick={() => void createSession(UNCATEGORIZED_ID, true)}
        >
          <MessageSquareDashed size="1.15em" />
        </button>
      </div>
      <div className="spacer" />
      <div className="rail-group rail-foot">
        <button
          className="icon-btn rail-btn"
          title={trashCount ? `回收站（${trashCount}）` : '回收站'}
          onClick={openTrash}
        >
          <Trash2 size="1.15em" />
          {trashCount > 0 && <span className="rail-badge">{trashCount > 99 ? '99+' : trashCount}</span>}
        </button>
        <button
          className="icon-btn rail-btn"
          title={hasUpdate ? '设置（有新版本）' : '设置'}
          onClick={() => openSettings()}
        >
          <Settings size="1.15em" />
          {hasUpdate && <span className="update-dot rail-dot" />}
        </button>
      </div>
    </>
  )
}
