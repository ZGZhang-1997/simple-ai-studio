import { useLayoutEffect, useRef, useState } from 'react'
import type { ChatParams, Settings } from '@shared/types'
import ModelOptions, { modelKey, parseModelKey } from '../common/ModelOptions'

/** 列表右侧窄于此值（像素）、而左侧更宽时，备注从左侧拉出 */
const MIN_NOTE_ROOM = 120

/** 输入框的模型下拉框；鼠标停在有备注的模型上时，从列表右侧拉出备注 */
export default function ModelSelect({
  settings,
  params,
  onChange
}: {
  settings: Settings
  params: ChatParams
  onChange: (patch: Partial<ChatParams>) => void
}): React.JSX.Element {
  const listRef = useRef<HTMLDivElement>(null)
  const noteRef = useRef<HTMLDivElement>(null)
  /** 鼠标停在哪个有备注的选项上 */
  const [hovered, setHovered] = useState<{ option: HTMLOptionElement; note: string } | null>(null)
  const models = settings.providers[params.providerId]?.models
  const name = models?.find((m) => m.enabled && m.id === params.model)?.name ?? params.model

  /** 备注与选项对齐，紧贴列表的边缘 */
  const place = (): void => {
    const box = noteRef.current
    if (!hovered || !box || !listRef.current) return
    const list = listRef.current.getBoundingClientRect()
    const option = hovered.option.getBoundingClientRect()
    const room = { left: list.left, right: window.innerWidth - list.right }
    const side = room.right < MIN_NOTE_ROOM && room.left > room.right ? 'left' : 'right'
    box.dataset.side = side
    box.style.maxWidth = `${room[side] - 8}px`
    box.style.left = side === 'right' ? `${list.right}px` : 'auto'
    box.style.right = side === 'left' ? `${window.innerWidth - list.left}px` : 'auto'
    const top = option.top + option.height / 2 - box.offsetHeight / 2
    box.style.top = `${Math.max(4, Math.min(top, window.innerHeight - box.offsetHeight - 4))}px`
  }

  useLayoutEffect(() => {
    // 展开的列表在页面最上层，备注也要放到最上层才不会被挡住
    if (hovered) noteRef.current?.showPopover()
    else noteRef.current?.hidePopover()
    place()
  })

  return (
    <>
      <select
        className="chip-select model-select"
        title="模型"
        value={modelKey(params.providerId, params.model)}
        onChange={(e) => onChange(parseModelKey(e.target.value))}
        onMouseOver={(e) => {
          const option = (e.target as Element).closest('option')
          const note = option?.dataset.note
          setHovered(option && note ? { option, note } : null)
        }}
        onMouseLeave={() => setHovered(null)}
        // 点选、用键盘选择时收起
        onMouseDown={() => setHovered(null)}
        onKeyDown={() => setHovered(null)}
      >
        <button>
          <span className="chip-label">{name}</span>
        </button>
        <div className="picker-scroll" ref={listRef} onScroll={place}>
          <ModelOptions settings={settings} providerId={params.providerId} model={params.model} />
        </div>
      </select>
      <div className="model-note-pop" popover="manual" ref={noteRef}>
        {hovered && (
          <div className="model-note-box" key={hovered.option.value}>
            {hovered.note}
          </div>
        )}
      </div>
    </>
  )
}
