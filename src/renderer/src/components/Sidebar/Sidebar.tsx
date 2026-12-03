import { FolderPlus, ListCollapse, MessageSquareDashed, MessageSquarePlus, Settings, Trash2 } from 'lucide-react'
import { createFolder, createSession, cycleFolderLevels, newFolderParent, useApp } from '../../store/appStore'
import { UNCATEGORIZED_ID } from '@shared/types'
import { useUi } from '../../store/uiStore'
import FolderTree from './FolderTree'

export default function Sidebar(): React.JSX.Element {
  const openSettings = useUi((s) => s.openSettings)
  const setRenaming = useUi((s) => s.setRenaming)
  const openTrash = useUi((s) => s.openTrash)
  const trashCount = useApp((s) => s.tree.trash.length)

  const onNewFolder = (): void => {
    const { selected } = useUi.getState()
    setRenaming(createFolder(newFolderParent(selected?.kind === 'folder' ? selected.id : null)))
  }

  return (
    <>
      <div className="sidebar-head">
        <span className="app-name">Simple AI Studio</span>
      </div>
      <div className="sidebar-new">
        <button className="new-chat-btn" onClick={() => void createSession()} title="新建会话 (Ctrl+N)">
          <MessageSquarePlus size="1.15em" />
          <span>新建会话</span>
        </button>
        <button
          className="new-chat-btn"
          onClick={() => void createSession(UNCATEGORIZED_ID, true)}
          title="新建临时会话：关闭时对话送入回收站"
        >
          <MessageSquareDashed size="1.15em" />
          <span>新建临时会话</span>
        </button>
      </div>
      <div className="explorer-head">
        <span>会话</span>
        <div className="explorer-tools">
          <button className="icon-btn" title="新建文件夹（选中文件夹时建在其中）" onClick={onNewFolder}>
            <FolderPlus size="1.05em" />
          </button>
          <button className="icon-btn" title="全部折叠，连续点击逐层展开" onClick={cycleFolderLevels}>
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
        <button className="foot-btn" onClick={() => openSettings()} title="设置 (Ctrl+,)">
          <Settings size="1.1em" />
          <span>设置</span>
        </button>
      </div>
    </>
  )
}
