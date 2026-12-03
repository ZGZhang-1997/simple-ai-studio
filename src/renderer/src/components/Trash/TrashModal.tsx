import { useEffect } from 'react'
import { Folder as FolderIcon, MessageSquare, RotateCcw, Trash2, X } from 'lucide-react'
import type { TrashItem } from '@shared/types'
import { purgeTrash, restoreTrash, RETENTION_OPTIONS, trashExpiry, useApp } from '../../store/appStore'
import { alertDialog, confirmDialog, showToast, useUi } from '../../store/uiStore'

const fmt = (t: number): string =>
  new Date(t).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })

const originalPath = (item: TrashItem): string =>
  item.ancestors.length
    ? item.ancestors
        .map((f) => f.name)
        .reverse()
        .join(' / ')
    : '根目录'

async function purge(ids: string[]): Promise<void> {
  try {
    await purgeTrash(ids)
  } catch (e) {
    await alertDialog('删除失败', (e as Error).message)
  }
}

export default function TrashModal(): React.JSX.Element {
  const trash = useApp((s) => s.tree.trash)
  const retention = useApp((s) => s.settings.trash.retention)
  const { closeTrash, openSettings } = useUi.getState()

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !useUi.getState().dialog) closeTrash()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeTrash])

  const items = [...trash].sort((a, b) => b.deletedAt - a.deletedAt)
  const remaining = (item: TrashItem): string => {
    const t = trashExpiry(item.deletedAt, retention)
    if (t === null) return ''
    return `${Math.max(0, Math.ceil((t - Date.now()) / 86400_000))} 天后清除`
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeTrash()}>
      <div className="trash">
        <div className="settings-head">
          <h2>回收站</h2>
          <button className="icon-btn" onClick={closeTrash} title="关闭 (Esc)">
            <X size="1.2em" />
          </button>
        </div>
        <div className="trash-bar">
          <span className="field-hint">
            保存时间：{RETENTION_OPTIONS.find((o) => o.value === retention)?.label}
          </span>
          <button
            className="link-btn"
            onClick={() => {
              closeTrash()
              openSettings('data')
            }}
          >
            更改
          </button>
          <div className="spacer" />
          <button
            className="btn"
            disabled={!items.length}
            onClick={() => {
              restoreTrash(items.map((i) => i.id))
              showToast('已全部还原')
            }}
          >
            <RotateCcw size="1em" /> 全部还原
          </button>
          <button
            className="btn btn-danger-ghost"
            disabled={!items.length}
            onClick={async () => {
              const ok = await confirmDialog('清空回收站', `回收站中的 ${items.length} 项将被彻底删除，无法恢复。`, {
                danger: true,
                okText: '清空'
              })
              if (ok) await purge(items.map((i) => i.id))
            }}
          >
            <Trash2 size="1em" /> 清空回收站
          </button>
        </div>
        <div className="trash-list">
          {items.length === 0 && <div className="empty-hint">回收站是空的</div>}
          {items.map((item) => (
            <div
              key={item.id}
              className="trash-item"
              title={item.kind === 'folder' ? item.sessions.map((s) => s.title).join('\n') : item.name}
            >
              {item.kind === 'folder' ? (
                <FolderIcon className="tree-icon folder" size="1.1em" />
              ) : (
                <MessageSquare className="tree-icon" size="1.1em" />
              )}
              <div className="trash-info">
                <div className="trash-name">{item.name}</div>
                <div className="trash-meta">
                  {item.kind === 'folder' &&
                    `含 ${item.folders.length - 1} 个子文件夹、${item.sessions.length} 个会话 · `}
                  原位置：{originalPath(item)} · 删除于 {fmt(item.deletedAt)}
                </div>
              </div>
              <span className="trash-remain">{remaining(item)}</span>
              <button
                className="btn"
                onClick={() => {
                  restoreTrash([item.id])
                  showToast(`已还原「${item.name}」`)
                }}
              >
                <RotateCcw size="1em" /> 还原
              </button>
              <button
                className="icon-btn"
                title="彻底删除"
                onClick={async () => {
                  const ok = await confirmDialog('彻底删除', `「${item.name}」将被彻底删除，无法恢复。`, {
                    danger: true,
                    okText: '彻底删除'
                  })
                  if (ok) await purge([item.id])
                }}
              >
                <Trash2 size="1em" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
