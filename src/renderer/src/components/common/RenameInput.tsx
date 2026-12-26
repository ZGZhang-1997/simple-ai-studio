import { useEffect, useRef, useState } from 'react'

/** 就地编辑名称、备注的输入框：Enter 或失去焦点时确定，Esc 取消（onDone 收到 null） */
export default function RenameInput({
  initial,
  onDone,
  className = 'rename-input',
  maxLength,
  placeholder
}: {
  initial: string
  onDone: (v: string | null) => void
  className?: string
  maxLength?: number
  placeholder?: string
}): React.JSX.Element {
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
      className={className}
      value={v}
      maxLength={maxLength}
      placeholder={placeholder}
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
