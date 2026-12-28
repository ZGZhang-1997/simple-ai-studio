import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Folder as FolderIcon, FolderOpen, History, Inbox, LoaderCircle } from 'lucide-react'
import { UNCATEGORIZED_ID, type Folder, type SessionMeta, type Tree } from '@shared/types'
import {
  canMoveFolder,
  canPlace,
  childEntries,
  compareEntries,
  createFolder,
  createSession,
  duplicateSession,
  makeSessionPermanent,
  moveFolder,
  moveSession,
  openPreview,
  openTab,
  placeEntry,
  entryKey,
  RECENT_SHOW,
  renameFolder,
  renameSession,
  toggleFolder,
  toggleRecent,
  trashFolder,
  trashSession,
  useApp,
  type TreeEntry
} from '../../store/appStore'
import { showToast, useUi, type MenuItem } from '../../store/uiStore'
import RenameInput from '../common/RenameInput'

type DragItem = { kind: 'session' | 'folder'; id: string }
let dragItem: DragItem | null = null

/** 拖放位置：插到这一行之前、之后（排序），或放入这个文件夹 */
type Zone = 'before' | 'after' | 'into'

/** 同级列表中 key 之后、不是正在拖动的那一项的下一项；没有时为 null（排到最后） */
function nextKey(list: TreeEntry[], key: string): string | null {
  const drag = dragItem && entryKey(dragItem)
  const i = list.findIndex((e) => entryKey(e) === key)
  const next = list.slice(i + 1).find((e) => entryKey(e) !== drag)
  return next ? entryKey(next) : null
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

/** 拖动时鼠标离目录树上、下边缘多近开始自动滚动（px），以及最慢、最快的滚动速度（px/帧） */
const AUTO_SCROLL_EDGE = 56
const AUTO_SCROLL_MIN = 0.6
const AUTO_SCROLL_MAX = 11

/** 拖动会话或文件夹时，鼠标靠近目录树的上、下边缘就自动滚动，越靠近边缘越快 */
function useDragAutoScroll(ref: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let speed = 0
    /** 不足 1px 的滚动量累积起来，慢速时也能平稳滚动 */
    let carry = 0
    let raf = 0
    /** 最近一次 dragover 的时间：拖出目录树后不再收到 dragover，停止滚动 */
    let last = 0
    const tick = (): void => {
      if (!speed || !dragItem || performance.now() - last > 200) {
        raf = 0
        return
      }
      carry += speed
      const step = Math.trunc(carry)
      if (step) {
        el.scrollTop += step
        carry -= step
      }
      raf = requestAnimationFrame(tick)
    }
    const onOver = (e: DragEvent): void => {
      if (!dragItem) return
      const r = el.getBoundingClientRect()
      const edge = Math.min(AUTO_SCROLL_EDGE, r.height / 4)
      const up = e.clientY - r.top
      const down = r.bottom - e.clientY
      // 速度随离边缘的距离按平方变化：刚进入边缘区域时很慢，贴近边缘时最快
      const rate = (d: number): number => {
        const t = (edge - Math.max(d, 0)) / edge
        return AUTO_SCROLL_MIN + (AUTO_SCROLL_MAX - AUTO_SCROLL_MIN) * t * t
      }
      speed = up < edge ? -rate(up) : down < edge ? rate(down) : 0
      last = performance.now()
      if (speed && !raf) raf = requestAnimationFrame(tick)
    }
    const stop = (): void => {
      speed = 0
    }
    // 捕获阶段监听：行上的 dragover 会阻止冒泡
    el.addEventListener('dragover', onOver, true)
    document.addEventListener('drop', stop, true)
    document.addEventListener('dragend', stop, true)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('dragover', onOver, true)
      document.removeEventListener('drop', stop, true)
      document.removeEventListener('dragend', stop, true)
    }
  }, [ref])
}

const zoneClass = (zone: Zone | null): string => (zone === 'into' ? ' drop-over' : zone ? ` drop-${zone}` : '')

/** 树的索引：文件夹（null 为最外层）→ 按显示顺序排列的子文件夹和会话（混合排序） */
function useIndex(tree: Tree): Map<string | null, TreeEntry[]> {
  return useMemo(() => {
    const children = new Map<string | null, TreeEntry[]>()
    const add = (k: string | null, e: TreeEntry): void => {
      const arr = children.get(k)
      if (arr) arr.push(e)
      else children.set(k, [e])
    }
    for (const item of tree.folders) add(item.parentId, { kind: 'folder', item })
    for (const item of tree.sessions) add(item.folderId, { kind: 'session', item })
    for (const v of children.values()) v.sort(compareEntries)
    return children
  }, [tree])
}

/** 文件夹及其所有子文件夹中的会话总数 */
function countSessions(index: Map<string | null, TreeEntry[]>, id: string, seen = new Set<string>()): number {
  if (seen.has(id)) return 0
  seen.add(id)
  let n = 0
  for (const k of index.get(id) ?? []) n += k.kind === 'session' ? 1 : countSessions(index, k.item.id, seen)
  return n
}

/**
 * 右键菜单的「移动到」：悬停后逐级弹出文件夹，点文件夹移入其中。
 * disabled：不能作为目标的文件夹；skip：连同子文件夹一起不列出的文件夹（移动文件夹时的自身）
 */
function moveToMenu(
  tree: Tree,
  onPick: (folderId: string) => void,
  disabled: (id: string) => boolean,
  skip?: string,
  extra: MenuItem[] = []
): MenuItem {
  const build = (parent: string | null): MenuItem[] =>
    childEntries(tree, parent)
      .filter((e): e is Extract<TreeEntry, { kind: 'folder' }> => e.kind === 'folder')
      .map(({ item: f }) => {
        const sub = f.id === skip ? [] : build(f.id)
        return {
          label: f.name,
          disabled: f.id === skip || disabled(f.id),
          onClick: () => onPick(f.id),
          children: sub.length ? sub : undefined
        }
      })
  return { label: '移动到', children: [...extra, ...build(null)] }
}

/** 打开会话为固定的标签页并把光标移到输入框（单击只预览，并保持目录树焦点，以便按 Del 删除） */
async function openAndFocus(id: string): Promise<void> {
  await openTab(id)
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus())
}

/** 子项的背景和选中框从上级层级线的右侧开始（取整到屏幕像素，各层文字到背景左端的距离都一样） */
const childStyle = (depth: number): React.CSSProperties => ({
  marginLeft: `round(${depth * 0.9 + 0.2}rem, var(--dp))`
})
/** 文件夹行的缩进 */
const rowStyle = (depth: number): React.CSSProperties =>
  depth === 0 ? { paddingLeft: '0.5rem' } : { ...childStyle(depth), paddingLeft: '0.3rem' }
/** 文件夹图标按层级着色（颜色在 theme.css 中按主题定义）：第一层至第五层各一种，第六层及更深统一为灰色 */
const folderColor = (depth: number): React.CSSProperties => ({ color: `var(--folder-${Math.min(depth + 1, 6)})` })
/** 层级线的位置：对齐文件夹行的箭头 */
const guideStyle = (depth: number): React.CSSProperties =>
  ({ '--guide-x': `${0.5 + depth * 0.9}rem` }) as React.CSSProperties

function SessionNode({
  meta,
  depth,
  siblings,
  recent
}: {
  meta: SessionMeta
  depth: number
  /** 同一文件夹中按显示顺序排列的文件夹和会话 */
  siblings: TreeEntry[]
  /** 显示在「最近」栏中：只是显示，不能拖动、不接受拖放，右键菜单没有「移动到」 */
  recent?: boolean
}): React.JSX.Element {
  const active = useApp((s) => s.settings.ui.activeTab === meta.id)
  const streaming = useApp((s) => !!s.streams[meta.id])
  const tree = useApp((s) => s.tree)
  // 同一会话在「最近」栏和所在文件夹中各有一行，重命名只在操作的那一行进行
  const renameKey = recent ? `recent:${meta.id}` : meta.id
  const renaming = useUi((s) => s.renamingId === renameKey)
  const selected = useUi((s) => s.selected?.id === meta.id)
  const { setRenaming, openMenu, select } = useUi.getState()
  const key = `s:${meta.id}`
  // 拖到会话的上半部分插到它前面，下半部分插到它后面（文件夹也可以，「未分类」中除外）
  const { zone, handlers } = useDropZone(
    (e) => {
      if (!dragItem || entryKey(dragItem) === key) return null
      if (!canPlace(tree, dragItem.kind, dragItem.id, meta.folderId)) return null
      const r = e.currentTarget.getBoundingClientRect()
      return e.clientY < r.top + r.height / 2 ? 'before' : 'after'
    },
    (z) => {
      if (!dragItem) return
      placeEntry(dragItem.kind, dragItem.id, meta.folderId, z === 'before' ? key : nextKey(siblings, key))
    }
  )

  /** 复制到原会话的下面；在「最近」栏中复制时那里看不到，另外提示 */
  const duplicate = async (): Promise<void> => {
    const id = await duplicateSession(meta.id)
    if (!id) return
    if (recent) {
      const folder = tree.folders.find((f) => f.id === meta.folderId)?.name
      showToast(`已复制到「${folder}」中原会话的下面`)
    } else {
      requestAnimationFrame(() =>
        document.querySelector(`.session-row[data-session="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      )
    }
  }

  const onMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    openMenu(e.clientX, e.clientY, [
      { label: '打开', onClick: () => void openTab(meta.id) },
      { label: '重命名', onClick: () => setRenaming(renameKey) },
      ...(meta.temporary ? [{ label: '转为正式会话', onClick: () => makeSessionPermanent(meta.id) }] : []),
      ...(recent
        ? []
        : [
            moveToMenu(
              tree,
              (fid) => moveSession(meta.id, fid),
              (fid) => fid === meta.folderId
            )
          ]),
      { label: '复制', onClick: () => void duplicate() },
      { separator: true },
      { label: '删除（移到回收站）', danger: true, onClick: () => trashSession(meta.id) }
    ])
  }

  return (
    <div
      className={`tree-row session-row${active ? ' active' : ''}${selected ? ' selected' : ''}${zoneClass(zone)}`}
      style={childStyle(depth)}
      {...(recent
        ? { 'data-recent-session': meta.id }
        : {
            'data-session': meta.id,
            draggable: !renaming,
            onDragStart: (e: React.DragEvent) => {
              dragItem = { kind: 'session', id: meta.id }
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', meta.title)
            },
            onDragEnd: () => (dragItem = null),
            ...handlers
          })}
      onFocus={() => select({ kind: 'session', id: meta.id })}
      onClick={() => {
        select({ kind: 'session', id: meta.id })
        void openPreview(meta.id)
      }}
      onDoubleClick={() => void openAndFocus(meta.id)}
      onContextMenu={onMenu}
      onKeyDown={(e) => {
        if (e.key === 'F2') setRenaming(renameKey)
        if (e.key === 'Enter') void openAndFocus(meta.id)
      }}
      tabIndex={0}
      title={meta.title}
    >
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
      {/* 正在生成回复 */}
      {streaming && <LoaderCircle className="tree-icon spin" size="1em" />}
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
  /** 同级按显示顺序排列的文件夹和会话 */
  siblings: TreeEntry[]
}): React.JSX.Element {
  const collapsed = useApp((s) => s.settings.ui.collapsedFolders.includes(folder.id))
  const tree = useApp((s) => s.tree)
  const renaming = useUi((s) => s.renamingId === folder.id)
  const selected = useUi((s) => s.selected?.id === folder.id)
  const { setRenaming, openMenu, select } = useUi.getState()
  /** 按下鼠标前是否已选中（按下时获得焦点就会选中，所以须在按下时记录） */
  const wasSelected = useRef(false)
  const isUncat = folder.id === UNCATEGORIZED_ID
  const key = `f:${folder.id}`
  const kids = index.get(folder.id) ?? []
  const sessionCount = countSessions(index, folder.id)

  const open = !collapsed && kids.length > 0
  /**
   * 拖到文件夹行上：上沿插到它前面，下沿插到它后面（展开且有内容时下沿紧接其子项，算放入），中间放入。
   * 最外层只能放文件夹，会话拖到最外层文件夹的上下沿也算放入。
   */
  const { zone, handlers } = useDropZone(
    (e) => {
      if (!dragItem || entryKey(dragItem) === key) return null
      const r = e.currentTarget.getBoundingClientRect()
      const y = (e.clientY - r.top) / r.height
      let z: Zone = y < 0.25 ? 'before' : y > 0.75 && !open ? 'after' : 'into'
      if (dragItem.kind === 'session') {
        if (isUncat || folder.parentId === null) z = 'into'
      } else if (isUncat) {
        // 「未分类」始终在最后，也不能有子文件夹：只能插到它前面
        z = 'before'
      }
      return canPlace(tree, dragItem.kind, dragItem.id, z === 'into' ? folder.id : folder.parentId) ? z : null
    },
    (z) => {
      if (!dragItem) return
      if (z === 'into') {
        if (dragItem.kind === 'session') moveSession(dragItem.id, folder.id)
        else moveFolder(dragItem.id, folder.id)
      } else {
        placeEntry(dragItem.kind, dragItem.id, folder.parentId, z === 'before' ? key : nextKey(siblings, key))
      }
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
        moveToMenu(
          tree,
          (fid) => moveFolder(folder.id, fid),
          (fid) => fid === folder.parentId || !canMoveFolder(tree, folder.id, fid),
          folder.id,
          [
            { label: '最外层', disabled: folder.parentId === null, onClick: () => moveFolder(folder.id, null) },
            { separator: true }
          ]
        ),
        { separator: true },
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
        // 点小三角：选中并展开或收起；点其他位置：第一下只选中，已选中时再点才展开或收起
        onClick={(e) => {
          const chevron = e.currentTarget.querySelector('.tree-chevron')?.getBoundingClientRect()
          const onChevron = !!chevron && e.clientX >= chevron.left - 4 && e.clientX <= chevron.right + 2
          if (onChevron || wasSelected.current) toggleFolder(folder.id)
          if (!wasSelected.current) select({ kind: 'folder', id: folder.id })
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
          <FolderIcon className="tree-icon folder" size="1em" style={folderColor(depth)} />
        ) : (
          <FolderOpen className="tree-icon folder" size="1em" style={folderColor(depth)} />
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
        {sessionCount > 0 && <span className="tree-count">{sessionCount}</span>}
      </div>
      {!collapsed && (
        <div className="tree-children" style={guideStyle(depth)}>
          {kids.map((k) =>
            k.kind === 'folder' ? (
              <FolderNode key={k.item.id} folder={k.item} depth={depth + 1} index={index} siblings={kids} />
            ) : (
              <SessionNode key={k.item.id} meta={k.item} depth={depth + 1} siblings={kids} />
            )
          )}
          {kids.length === 0 && (
            <div className="tree-empty" style={childStyle(depth + 1)}>
              空
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** 「最近」栏：最近正式打开的会话（只是显示，不影响它们在文件夹中的位置） */
function RecentSection(): React.JSX.Element {
  const collapsed = useApp((s) => s.settings.ui.recentCollapsed)
  const recentIds = useApp((s) => s.settings.ui.recentSessions)
  const sessions = useApp((s) => s.tree.sessions)
  const metas = useMemo(() => {
    const byId = new Map(sessions.map((m) => [m.id, m]))
    return recentIds
      .map((id) => byId.get(id))
      .filter((m): m is SessionMeta => !!m)
      .slice(0, RECENT_SHOW)
  }, [recentIds, sessions])

  return (
    <div
      className="tree-folder tree-recent"
      // 不接受拖放（也不交给目录树的空白处）
      onDragOver={(e) => e.stopPropagation()}
      onDrop={(e) => e.stopPropagation()}
    >
      <div
        className="tree-row folder-row recent-row"
        style={rowStyle(0)}
        onClick={toggleRecent}
        onContextMenu={(e) => {
          // 暂时没有右键菜单
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <ChevronRight className={`tree-chevron${collapsed ? '' : ' open'}`} size="1em" />
        <History className="tree-icon" size="1em" />
        <span className="tree-label">最近</span>
      </div>
      {!collapsed && (
        <div className="tree-children" style={guideStyle(0)}>
          {metas.map((m) => (
            <SessionNode key={m.id} meta={m} depth={1} siblings={[]} recent />
          ))}
          {metas.length === 0 && (
            <div className="tree-empty" style={childStyle(1)}>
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
  const roots = index.get(null) ?? []
  const activeTab = useApp((s) => s.settings.ui.activeTab)
  const treeRef = useRef<HTMLDivElement>(null)
  useDragAutoScroll(treeRef)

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
      ref={treeRef}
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
      <RecentSection />
      {roots.map(
        (k) =>
          k.kind === 'folder' && <FolderNode key={k.item.id} folder={k.item} depth={0} index={index} siblings={roots} />
      )}
    </div>
  )
}
