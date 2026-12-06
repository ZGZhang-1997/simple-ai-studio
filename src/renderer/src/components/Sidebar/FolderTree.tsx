import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Folder as FolderIcon,
  FolderOpen,
  Inbox,
  LoaderCircle,
  MessageSquare,
  MessageSquareDashed
} from 'lucide-react'
import { UNCATEGORIZED_ID, type Folder, type SessionMeta, type Tree } from '@shared/types'
import {
  canMoveFolder,
  compareFolders,
  compareSessions,
  createFolder,
  createSession,
  makeSessionPermanent,
  moveFolder,
  moveSession,
  openTab,
  placeFolder,
  placeSession,
  renameFolder,
  renameSession,
  toggleFolder,
  trashFolder,
  trashSession,
  useApp
} from '../../store/appStore'
import { useUi, type MenuItem } from '../../store/uiStore'
import RenameInput from '../common/RenameInput'

type DragItem = { kind: 'session' | 'folder'; id: string }
let dragItem: DragItem | null = null

const sortFolders = (folders: Folder[]): Folder[] => [...folders].sort(compareFolders)

/** 拖放位置：插到这一行之前、之后（排序），或放入这个文件夹 */
type Zone = 'before' | 'after' | 'into'

/** 列表中 id 之后、不是正在拖动的那一项的下一项；没有时为 null（排到最后） */
function nextId(list: { id: string }[], id: string): string | null {
  const i = list.findIndex((x) => x.id === id)
  return list.slice(i + 1).find((x) => x.id !== dragItem?.id)?.id ?? null
}

/** 行的拖放处理：compute 根据鼠标位置给出拖放位置（null 表示不能放），drop 执行 */
function useDropZone(
  compute: (e: React.DragEvent<HTMLElement>) => Zone | null,
  drop: (zone: Zone) => void
): { zone: Zone | null; handlers: React.HTMLAttributes<HTMLElement> } {
  const [zone, setZone] = useState<Zone | null>(null)
  return {
    zone,
    handlers: {
      onDragOver: (e) => {
        if (!dragItem) return
        // 行上的拖放不再交给目录树的空白处（移到根层级）处理
        e.stopPropagation()
        const z = compute(e)
        if (z) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }
        setZone(z)
      },
      onDragLeave: () => setZone(null),
      onDrop: (e) => {
        if (!dragItem) return
        e.preventDefault()
        e.stopPropagation()
        const z = compute(e)
        setZone(null)
        if (z) drop(z)
        dragItem = null
      }
    }
  }
}

const zoneClass = (zone: Zone | null): string => (zone === 'into' ? ' drop-over' : zone ? ` drop-${zone}` : '')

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
    for (const v of folderSessions.values()) v.sort(compareSessions)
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

/** 打开会话并把光标移到输入框（单击只打开并保持目录树焦点，以便按 Del 删除） */
async function openAndFocus(id: string): Promise<void> {
  await openTab(id)
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus())
}

const indentStyle = (depth: number): React.CSSProperties => ({ paddingLeft: `${0.5 + depth * 0.9}rem` })
/** 行的缩进：子项的背景和选中框从上级层级线的右侧开始，内容位置与 indentStyle 相同 */
const rowStyle = (depth: number): React.CSSProperties =>
  depth === 0 ? { paddingLeft: '0.5rem' } : { marginLeft: `${depth * 0.9 + 0.2}rem`, paddingLeft: '0.3rem' }
/** 层级线的位置：对齐文件夹行的箭头 */
const guideStyle = (depth: number): React.CSSProperties =>
  ({ '--guide-x': `${0.5 + depth * 0.9}rem` }) as React.CSSProperties

function SessionNode({
  meta,
  depth,
  siblings
}: {
  meta: SessionMeta
  depth: number
  /** 同一文件夹中按显示顺序排列的会话 */
  siblings: SessionMeta[]
}): React.JSX.Element {
  const active = useApp((s) => s.settings.ui.activeTab === meta.id)
  const streaming = useApp((s) => !!s.streams[meta.id])
  const tree = useApp((s) => s.tree)
  const renaming = useUi((s) => s.renamingId === meta.id)
  const selected = useUi((s) => s.selected?.id === meta.id)
  const { setRenaming, openMenu, select } = useUi.getState()
  const Icon = meta.temporary ? MessageSquareDashed : MessageSquare
  // 拖动会话到另一个会话的上半部分插到它前面，下半部分插到它后面
  const { zone, handlers } = useDropZone(
    (e) => {
      if (dragItem?.kind !== 'session' || dragItem.id === meta.id) return null
      const r = e.currentTarget.getBoundingClientRect()
      return e.clientY < r.top + r.height / 2 ? 'before' : 'after'
    },
    (z) => {
      if (!dragItem) return
      placeSession(dragItem.id, meta.folderId, z === 'before' ? meta.id : nextId(siblings, meta.id))
    }
  )

  const onMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    openMenu(e.clientX, e.clientY, [
      { label: '打开', onClick: () => void openTab(meta.id) },
      { label: '重命名', onClick: () => setRenaming(meta.id) },
      ...(meta.temporary ? [{ label: '转为正式会话', onClick: () => makeSessionPermanent(meta.id) }] : []),
      { separator: true },
      { label: '移动到', header: true },
      ...moveTargets(
        tree,
        (fid) => moveSession(meta.id, fid),
        (fid) => fid === meta.folderId
      ),
      { separator: true },
      { label: '删除（移到回收站）', danger: true, onClick: () => trashSession(meta.id) }
    ])
  }

  return (
    <div
      className={`tree-row session-row${active ? ' active' : ''}${selected ? ' selected' : ''}${zoneClass(zone)}`}
      style={rowStyle(depth)}
      draggable={!renaming}
      onDragStart={(e) => {
        dragItem = { kind: 'session', id: meta.id }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', meta.title)
      }}
      onDragEnd={() => (dragItem = null)}
      {...handlers}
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
  index,
  siblings
}: {
  folder: Folder
  depth: number
  index: ReturnType<typeof useIndex>
  /** 同级按显示顺序排列的文件夹 */
  siblings: Folder[]
}): React.JSX.Element {
  const collapsed = useApp((s) => s.settings.ui.collapsedFolders.includes(folder.id))
  const tree = useApp((s) => s.tree)
  const renaming = useUi((s) => s.renamingId === folder.id)
  const selected = useUi((s) => s.selected?.id === folder.id)
  const { setRenaming, openMenu, select } = useUi.getState()
  /** 按下鼠标前是否已选中（按下时获得焦点就会选中，所以须在按下时记录） */
  const wasSelected = useRef(false)
  const isUncat = folder.id === UNCATEGORIZED_ID
  const subFolders = index.childFolders.get(folder.id) ?? []
  const sessions = index.folderSessions.get(folder.id) ?? []

  const open = !collapsed && (subFolders.length > 0 || sessions.length > 0)
  /**
   * 会话拖到文件夹行上：放入。
   * 文件夹拖到文件夹行上：上沿插到它前面，下沿插到它后面（展开且有内容时下沿紧接其子项，算放入），中间放入。
   */
  const { zone, handlers } = useDropZone(
    (e) => {
      if (!dragItem || dragItem.id === folder.id) return null
      if (dragItem.kind === 'session') return 'into'
      const r = e.currentTarget.getBoundingClientRect()
      const y = (e.clientY - r.top) / r.height
      const z: Zone = y < 0.25 ? 'before' : y > 0.75 && !open ? 'after' : 'into'
      // 「未分类」始终在最前，也不能有子文件夹：只能插到它后面
      if (isUncat && z !== 'after') return null
      const parent = z === 'into' ? folder.id : folder.parentId
      return canMoveFolder(tree, dragItem.id, parent) ? z : null
    },
    (z) => {
      if (!dragItem) return
      if (dragItem.kind === 'session') moveSession(dragItem.id, folder.id)
      else if (z === 'into') moveFolder(dragItem.id, folder.id)
      else placeFolder(dragItem.id, folder.parentId, z === 'before' ? folder.id : nextId(siblings, folder.id))
    }
  )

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
        className={`tree-row folder-row${zoneClass(zone)}${isUncat ? ' uncategorized' : ''}${selected ? ' selected' : ''}`}
        style={rowStyle(depth)}
        draggable={!isUncat && !renaming}
        onDragStart={(e) => {
          dragItem = { kind: 'folder', id: folder.id }
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', folder.name)
        }}
        onDragEnd={() => (dragItem = null)}
        {...handlers}
        onFocus={() => select({ kind: 'folder', id: folder.id })}
        onMouseDown={() => (wasSelected.current = useUi.getState().selected?.id === folder.id)}
        // 第一下只选中，已选中时再点才展开或收起
        onClick={() => {
          if (wasSelected.current) toggleFolder(folder.id)
          else select({ kind: 'folder', id: folder.id })
          wasSelected.current = true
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
            <FolderNode key={f.id} folder={f} depth={depth + 1} index={index} siblings={subFolders} />
          ))}
          {sessions.map((s) => (
            <SessionNode key={s.id} meta={s} depth={depth + 1} siblings={sessions} />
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
        <FolderNode key={f.id} folder={f} depth={0} index={index} siblings={roots} />
      ))}
    </div>
  )
}
