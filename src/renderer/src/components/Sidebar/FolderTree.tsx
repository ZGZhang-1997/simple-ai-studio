import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Folder as FolderIcon, FolderOpen, Inbox, LoaderCircle, MessageSquare, MessageSquareDashed } from 'lucide-react'
import { UNCATEGORIZED_ID, type Folder, type SessionMeta, type Tree } from '@shared/types'
import {
  createFolder,
  createSession,
  descendantFolderIds,
  moveFolder,
  moveSession,
  openTab,
  renameFolder,
  renameSession,
  toggleFolder,
  trashFolder,
  trashSession,
  useApp
} from '../../store/appStore'
import { useUi, type MenuItem } from '../../store/uiStore'

type DragItem = { kind: 'session' | 'folder'; id: string }
let dragItem: DragItem | null = null

const collator = new Intl.Collator('zh-CN', { numeric: true })

function sortFolders(folders: Folder[]): Folder[] {
  return [...folders].sort((a, b) => {
    if (a.id === UNCATEGORIZED_ID) return -1
    if (b.id === UNCATEGORIZED_ID) return 1
    return collator.compare(a.name, b.name)
  })
}

/** 树的索引：父 → 子文件夹、文件夹 → 会话 */
function useIndex(tree: Tree): {
  childFolders: Map<string | null, Folder[]>
  folderSessions: Map<string, SessionMeta[]>
} {
  return useMemo(() => {
    const childFolders = new Map<string | null, Folder[]>()
    for (const f of tree.folders) {
      const arr = childFolders.get(f.parentId) ?? []
      arr.push(f)
      childFolders.set(f.parentId, arr)
    }
    for (const [k, v] of childFolders) childFolders.set(k, sortFolders(v))
    const folderSessions = new Map<string, SessionMeta[]>()
    for (const s of tree.sessions) {
      const arr = folderSessions.get(s.folderId) ?? []
      arr.push(s)
      folderSessions.set(s.folderId, arr)
    }
    for (const v of folderSessions.values()) v.sort((a, b) => b.createdAt - a.createdAt)
    return { childFolders, folderSessions }
  }, [tree])
}

/** “移动到”菜单项：按层级列出所有文件夹 */
function moveTargets(tree: Tree, onPick: (folderId: string) => void, disabled: (id: string) => boolean): MenuItem[] {
  const items: MenuItem[] = []
  const walk = (parent: string | null, depth: number): void => {
    for (const f of sortFolders(tree.folders.filter((x) => x.parentId === parent))) {
      items.push({ label: f.name, indent: depth + 1, disabled: disabled(f.id), onClick: () => onPick(f.id) })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return items
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }): React.JSX.Element {
  const [v, setV] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (val: string | null): void => {
    if (done.current) return
    done.current = true
    onDone(val)
  }
  return (
    <input
      ref={ref}
      className="rename-input"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(v)
        if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(v)}
    />
  )
}

/** 打开会话并把光标移到输入框（单击只打开并保持目录树焦点，以便按 Del 删除） */
async function openAndFocus(id: string): Promise<void> {
  await openTab(id)
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus())
}

const indentStyle = (depth: number): React.CSSProperties => ({ paddingLeft: `${0.5 + depth * 0.9}rem` })
/** 层级线的位置：对齐文件夹行的箭头 */
const guideStyle = (depth: number): React.CSSProperties =>
  ({ '--guide-x': `${0.5 + depth * 0.9}rem` }) as React.CSSProperties

function SessionNode({ meta, depth }: { meta: SessionMeta; depth: number }): React.JSX.Element {
  const active = useApp((s) => s.settings.ui.activeTab === meta.id)
  const streaming = useApp((s) => !!s.streams[meta.id])
  const tree = useApp((s) => s.tree)
  const renaming = useUi((s) => s.renamingId === meta.id)
  const selected = useUi((s) => s.selected?.id === meta.id)
  const { setRenaming, openMenu, select } = useUi.getState()
  const Icon = meta.temporary ? MessageSquareDashed : MessageSquare

  const onMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    openMenu(e.clientX, e.clientY, [
      { label: '打开', onClick: () => void openTab(meta.id) },
      { label: '重命名', onClick: () => setRenaming(meta.id) },
      { separator: true },
      { label: '移动到', header: true },
      ...moveTargets(tree, (fid) => moveSession(meta.id, fid), (fid) => fid === meta.folderId),
      { separator: true },
      { label: '删除（移到回收站）', danger: true, onClick: () => trashSession(meta.id) }
    ])
  }

  return (
    <div
      className={`tree-row session-row${active ? ' active' : ''}${selected ? ' selected' : ''}`}
      style={indentStyle(depth)}
      draggable={!renaming}
      onDragStart={(e) => {
        dragItem = { kind: 'session', id: meta.id }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', meta.title)
      }}
      onDragEnd={() => (dragItem = null)}
      onFocus={() => select({ kind: 'session', id: meta.id })}
      onClick={() => {
        select({ kind: 'session', id: meta.id })
        void openTab(meta.id)
      }}
      onDoubleClick={() => void openAndFocus(meta.id)}
      onContextMenu={onMenu}
      onKeyDown={(e) => {
        if (e.key === 'F2') setRenaming(meta.id)
        if (e.key === 'Enter') void openAndFocus(meta.id)
      }}
      tabIndex={0}
      title={meta.title}
    >
      <span className="tree-chevron" />
      {streaming ? <LoaderCircle className="tree-icon spin" size="1em" /> : <Icon className="tree-icon" size="1em" />}
      {renaming ? (
        <RenameInput
          initial={meta.title}
          onDone={(v) => {
            setRenaming(null)
            if (v !== null) renameSession(meta.id, v)
          }}
        />
      ) : (
        <span className="tree-label">{meta.title}</span>
      )}
    </div>
  )
}

function FolderNode({
  folder,
  depth,
  index
}: {
  folder: Folder
  depth: number
  index: ReturnType<typeof useIndex>
}): React.JSX.Element {
  const collapsed = useApp((s) => s.settings.ui.collapsedFolders.includes(folder.id))
  const tree = useApp((s) => s.tree)
  const renaming = useUi((s) => s.renamingId === folder.id)
  const selected = useUi((s) => s.selected?.id === folder.id)
  const { setRenaming, openMenu, select } = useUi.getState()
  const [dropOver, setDropOver] = useState(false)
  const isUncat = folder.id === UNCATEGORIZED_ID
  const subFolders = index.childFolders.get(folder.id) ?? []
  const sessions = index.folderSessions.get(folder.id) ?? []

  const canDrop = (): boolean => {
    if (!dragItem) return false
    if (dragItem.kind === 'session') return true
    if (isUncat || dragItem.id === folder.id) return false
    return !descendantFolderIds(tree, dragItem.id).has(folder.id)
  }

  const onMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const items: MenuItem[] = [{ label: '在此新建会话', onClick: () => void createSession(folder.id) }]
    if (!isUncat) {
      items.push(
        { label: '新建子文件夹', onClick: () => setRenaming(createFolder(folder.id)) },
        { separator: true },
        { label: '重命名', onClick: () => setRenaming(folder.id) },
        { label: '移动到根目录', disabled: folder.parentId === null, onClick: () => moveFolder(folder.id, null) },
        { label: '删除（移到回收站）', danger: true, onClick: () => trashFolder(folder.id) }
      )
    }
    openMenu(e.clientX, e.clientY, items)
  }

  return (
    <div className="tree-folder">
      <div
        className={`tree-row folder-row${dropOver ? ' drop-over' : ''}${isUncat ? ' uncategorized' : ''}${selected ? ' selected' : ''}`}
        style={indentStyle(depth)}
        draggable={!isUncat && !renaming}
        onDragStart={(e) => {
          dragItem = { kind: 'folder', id: folder.id }
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', folder.name)
        }}
        onDragEnd={() => (dragItem = null)}
        onDragOver={(e) => {
          if (!canDrop()) return
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = 'move'
          setDropOver(true)
        }}
        onDragLeave={() => setDropOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDropOver(false)
          if (!dragItem || !canDrop()) return
          if (dragItem.kind === 'session') moveSession(dragItem.id, folder.id)
          else moveFolder(dragItem.id, folder.id)
          dragItem = null
        }}
        onFocus={() => select({ kind: 'folder', id: folder.id })}
        onClick={() => {
          select({ kind: 'folder', id: folder.id })
          toggleFolder(folder.id)
        }}
        onContextMenu={onMenu}
        onKeyDown={(e) => e.key === 'F2' && !isUncat && setRenaming(folder.id)}
        tabIndex={0}
        title={folder.name}
      >
        <ChevronRight className={`tree-chevron${collapsed ? '' : ' open'}`} size="1em" />
        {isUncat ? (
          <Inbox className="tree-icon" size="1em" />
        ) : collapsed ? (
          <FolderIcon className="tree-icon folder" size="1em" />
        ) : (
          <FolderOpen className="tree-icon folder" size="1em" />
        )}
        {renaming ? (
          <RenameInput
            initial={folder.name}
            onDone={(v) => {
              setRenaming(null)
              if (v !== null) renameFolder(folder.id, v)
            }}
          />
        ) : (
          <span className="tree-label">{folder.name}</span>
        )}
        {sessions.length > 0 && <span className="tree-count">{sessions.length}</span>}
      </div>
      {!collapsed && (
        <div className="tree-children" style={guideStyle(depth)}>
          {subFolders.map((f) => (
            <FolderNode key={f.id} folder={f} depth={depth + 1} index={index} />
          ))}
          {sessions.map((s) => (
            <SessionNode key={s.id} meta={s} depth={depth + 1} />
          ))}
          {subFolders.length === 0 && sessions.length === 0 && (
            <div className="tree-empty" style={indentStyle(depth + 2)}>
              空
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function FolderTree(): React.JSX.Element {
  const tree = useApp((s) => s.tree)
  const index = useIndex(tree)
  const { openMenu, setRenaming } = useUi.getState()
  const [rootOver, setRootOver] = useState(false)
  const roots = index.childFolders.get(null) ?? []
  const activeTab = useApp((s) => s.settings.ui.activeTab)

  // 切换标签页时，目录树高亮跟随当前会话
  useEffect(() => {
    useUi.getState().select(activeTab ? { kind: 'session', id: activeTab } : null)
  }, [activeTab])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Delete' || e.repeat) return
    const ui = useUi.getState()
    if (!ui.selected || ui.dialog || ui.settingsOpen || ui.trashOpen) return
    // 选中项被折叠隐藏时不响应，避免误删看不见的内容
    if (!e.currentTarget.querySelector('.tree-row.selected')) return
    e.preventDefault()
    ui.closeMenu()
    if (ui.selected.kind === 'session') trashSession(ui.selected.id)
    else trashFolder(ui.selected.id)
  }

  return (
    <div
      className={`tree${rootOver ? ' drop-over' : ''}`}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        // 点击空白处取消选中，之后「新建文件夹」建在最外层
        if (e.target === e.currentTarget) useUi.getState().select(null)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        openMenu(e.clientX, e.clientY, [
          { label: '新建会话', onClick: () => void createSession() },
          { label: '新建文件夹', onClick: () => setRenaming(createFolder(null)) }
        ])
      }}
      onDragOver={(e) => {
        if (dragItem?.kind !== 'folder') return
        e.preventDefault()
        setRootOver(true)
      }}
      onDragLeave={() => setRootOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setRootOver(false)
        if (dragItem?.kind === 'folder') moveFolder(dragItem.id, null)
        dragItem = null
      }}
    >
      {roots.map((f) => (
        <FolderNode key={f.id} folder={f} depth={0} index={index} />
      ))}
    </div>
  )
}
