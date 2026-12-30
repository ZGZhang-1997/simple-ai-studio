import { useCallback, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { ProviderConfig } from '@shared/types'
import { useDismiss } from '../../lib/useDismiss'

/** 选择厂商的下拉菜单；自定义的厂商后面有删除按钮（原生下拉框的选项中不能放按钮） */
export default function ProviderPicker({
  providers,
  value,
  onSelect,
  onDelete,
  label = '模型厂商'
}: {
  providers: ProviderConfig[]
  value: string
  onSelect: (id: string) => void
  onDelete?: (provider: ProviderConfig) => void
  label?: string
}): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  /** 鼠标或方向键所在的一项 */
  const [active, setActive] = useState(0)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, rootRef)

  const show = (): void => {
    setActive(providers.findIndex((p) => p.id === value))
    setOpen(true)
  }
  const pick = (id: string): void => {
    close()
    onSelect(id)
  }
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) show()
      else setActive((i) => Math.min(providers.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (open && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      pick(providers[active].id)
    } else if (e.key === 'Tab') close()
  }

  return (
    <div className="provider-picker" ref={rootRef}>
      <button
        className="select provider-picker-btn"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
      >
        {providers.find((p) => p.id === value)?.name}
      </button>
      {open && (
        <div className="provider-menu" role="listbox">
          {providers.map((p, i) => (
            <div
              key={p.id}
              role="option"
              aria-selected={p.id === value}
              className={`provider-option${i === active ? ' active' : ''}`}
              ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(p.id)}
            >
              <span className="provider-option-name">{p.name}</span>
              {p.protocol && onDelete && (
                <button
                  className="icon-btn"
                  title="删除"
                  onClick={(e) => {
                    e.stopPropagation()
                    close()
                    onDelete(p)
                  }}
                >
                  <Trash2 size="0.95em" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
