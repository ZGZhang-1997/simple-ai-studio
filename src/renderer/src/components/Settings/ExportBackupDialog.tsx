import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, Folder as FolderIcon, Inbox } from 'lucide-react'
import { selectTree } from '@shared/backup'
import { UNCATEGORIZED_ID, type Folder, type SessionMeta, type Tree } from '@shared/types'
import { childEntries, errText, flushAll, useApp } from '../../store/appStore'
import { alertDialog, showToast, useUi } from '../../store/uiStore'
import { useDismiss } from '../../lib/useDismiss'

interface FolderNode {
  folder: Folder
  entries: (FolderNode | SessionMeta)[]
  /** 其中（含子文件夹）所有会话的 ID */
  ids: string[]
}

/** 按左侧目录的顺序列出有会话的文件夹 */
function folderNodes(tree: Tree, container: string | null): FolderNode['entries'] {
  return childEntries(tree, container).flatMap((e): FolderNode['entries'] => {
    if (e.kind === 'session') return [e.item]
    const entries = folderNodes(tree, e.item.id)
    if (!entries.length) return []
    return [{ folder: e.item, entries, ids: entries.flatMap((x) => ('ids' in x ? x.ids : [x.id])) }]
  })
}

/** 复选框；只选了一部分时显示为横线 */
function Check({
  ids,
  selected,
  onChange
}: {
  ids: string[]
  selected: ReadonlySet<string>
  onChange: (ids: string[], on: boolean) => void
}): React.JSX.Element {
  const n = ids.filter((id) => selected.has(id)).length
  return (
    <input
      type="checkbox"
      checked={ids.length > 0 && n === ids.length}
      ref={(el) => {
        if (el) el.indeterminate = n > 0 && n < ids.length
      }}
      onChange={() => onChange(ids, n < ids.length)}
    />
  )
}

/** 导出备份：选择要导出的会话 */
export default function ExportBackupDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const tree = useApp((s) => s.tree)
  const nodes = useMemo(() => folderNodes(tree, null), [tree])
  const all = useMemo(() => tree.sessions.map((s) => s.id), [tree])
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(all))
  /** 收起的文件夹，打开时与左侧目录一致 */
  const [collapsed, setCollapsed] = useState(() => new Set(useApp.getState().settings.ui.collapsedFolders))
  const [busy, setBusy] = useState(false)
  const asking = useUi((s) => !!s.dialog)
  const close = (): void => {
    if (!busy) onClose()
  }
  useDismiss(!asking, close)

  const select = (ids: string[], on: boolean): void =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  const toggle = (id: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      await flushAll()
      const done = await window.api.exportBackup(selectTree(tree, selected))
      if (!done) return
      onClose()
      if (done.missing) await alertDialog('备份已导出', `${done.missing}个会话的内容缺失，没有导出。`)
      else showToast('备份已导出')
    } catch (e) {
      await alertDialog('导出失败', errText(e))
    } finally {
      setBusy(false)
    }
  }

  const rows = (entries: FolderNode['entries'], depth: number): React.ReactNode =>
    entries.map((e) => {
      const style = { paddingLeft: `${0.4 + depth * 1.35}rem` }
      if (!('ids' in e)) {
        return (
          <div key={e.id} className="pick-row" style={style}>
            <span className="pick-toggle" />
            <label>
              <Check ids={[e.id]} selected={selected} onChange={select} />
              <span className="tree-label">{e.title}</span>
            </label>
          </div>
        )
      }
      const open = !collapsed.has(e.folder.id)
      const Icon = e.folder.id === UNCATEGORIZED_ID ? Inbox : FolderIcon
      return (
        <div key={e.folder.id}>
          <div className="pick-row folder" style={style}>
            <button className="pick-toggle" aria-expanded={open} onClick={() => toggle(e.folder.id)}>
              <ChevronRight className={`tree-chevron${open ? ' open' : ''}`} size="1em" />
            </button>
            <label>
              <Check ids={e.ids} selected={selected} onChange={select} />
              <Icon
                className="tree-icon"
                size="1.05em"
                style={
                  e.folder.id === UNCATEGORIZED_ID ? undefined : { color: `var(--folder-${Math.min(depth + 1, 6)})` }
                }
              />
              <span className="tree-label">{e.folder.name}</span>
              <span className="tree-count">{e.ids.length}</span>
            </label>
          </div>
          {open && rows(e.entries, depth + 1)}
        </div>
      )
    })

  const count = all.filter((id) => selected.has(id)).length

  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog export-dialog">
        <div className="dialog-title">导出备份</div>
        <div className="pick-head">
          <label className="check-inline">
            <Check ids={all} selected={selected} onChange={select} />
            全选
          </label>
          <span className="field-hint">
            已选 {count} / {all.length} 个会话
          </span>
        </div>
        <div className="pick-list">
          {rows(nodes, 0)}
          {!all.length && <div className="empty-hint">没有会话</div>}
        </div>
        <div className="field-hint">会话所在的各级文件夹和设置也会一起导出，不包含 API Key 和随提问发送的文件。</div>
        <div className="dialog-actions">
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn btn-primary" disabled={busy || !count} autoFocus onClick={() => void save()}>
            导出
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
