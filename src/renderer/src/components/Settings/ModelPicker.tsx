import { useEffect, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { ProviderConfig } from '@shared/types'

type Models = ProviderConfig['models']

/** 下拉菜单式选择要使用的模型：可多选，选择时菜单不关闭；点菜单以外或按 Esc 关闭 */
export default function ModelPicker({
  models,
  open,
  setOpen,
  onChange
}: {
  models: Models
  open: boolean
  setOpen: (open: boolean) => void
  onChange: (models: Models) => void
}): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (!open) return
    setFilter('')
    // 菜单在设置页下方放不下时滚动到能完整看到
    menuRef.current?.scrollIntoView({ block: 'nearest' })
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      // 只关闭菜单，不关闭设置窗口
      e.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, setOpen])

  const chosen = models.filter((m) => m.enabled)
  const key = filter.trim().toLowerCase()
  const shown = models.filter((m) => !key || m.id.toLowerCase().includes(key) || m.name.toLowerCase().includes(key))

  return (
    <div className="model-picker" ref={rootRef}>
      <button
        className="select model-picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {chosen.length ? `已选 ${chosen.length} 个：${chosen.map((m) => m.name).join('、')}` : '未选择模型'}
      </button>
      {open && (
        <div className="model-picker-menu" ref={menuRef}>
          {models.length > 8 && (
            <input
              className="input"
              placeholder="筛选模型…"
              value={filter}
              autoFocus
              onChange={(e) => setFilter(e.target.value)}
              spellCheck={false}
            />
          )}
          <div className="model-list">
            {shown.map((m) => (
              <label key={m.id} className="model-item">
                <input
                  type="checkbox"
                  checked={m.enabled}
                  onChange={(e) =>
                    onChange(models.map((x) => (x.id === m.id ? { ...x, enabled: e.target.checked } : x)))
                  }
                />
                <span className="model-name">{m.name}</span>
                <span className="model-id">{m.id}</span>
                <button
                  className="icon-btn"
                  title="移除"
                  onClick={(e) => {
                    e.preventDefault()
                    onChange(models.filter((x) => x.id !== m.id))
                  }}
                >
                  <Trash2 size="0.95em" />
                </button>
              </label>
            ))}
            {shown.length === 0 && <div className="empty-hint">{models.length ? '没有符合的模型' : '暂无模型'}</div>}
          </div>
        </div>
      )}
    </div>
  )
}
