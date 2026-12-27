import { useEffect, useRef, useState } from 'react'
import { useUi } from '../../store/uiStore'

export default function Dialog(): React.JSX.Element | null {
  const dialog = useUi((s) => s.dialog)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!dialog) return
    setValue(dialog.defaultValue ?? '')
    setTimeout(() => {
      if (dialog.kind === 'prompt') inputRef.current?.select()
      else okRef.current?.focus()
    }, 0)
  }, [dialog])

  if (!dialog) return null
  const primary = dialog.choices?.find((c) => c.primary) ?? dialog.choices?.[0]
  const cancel = (): void => dialog.resolve(dialog.kind === 'prompt' || dialog.kind === 'choice' ? null : false)
  const ok = (): void =>
    dialog.resolve(dialog.kind === 'prompt' ? value : dialog.kind === 'choice' ? (primary?.value ?? null) : true)

  return (
    <div className="overlay dialog-overlay" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        className="dialog"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            // 只关闭这个对话框，不关闭下面的设置、回收站等窗口
            e.stopPropagation()
            cancel()
          }
          // 焦点在按钮上时由按钮自身响应，否则在「取消」上按 Enter 会变成确定
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !(e.target instanceof HTMLButtonElement)) ok()
        }}
      >
        {dialog.title && <div className="dialog-title">{dialog.title}</div>}
        {dialog.message && <div className={`dialog-msg${dialog.title ? '' : ' solo'}`}>{dialog.message}</div>}
        {dialog.kind === 'prompt' && (
          <input ref={inputRef} className="input" value={value} onChange={(e) => setValue(e.target.value)} />
        )}
        <div className="dialog-actions">
          {dialog.kind === 'choice' ? (
            // 多个选项时「取消」放在最后
            <>
              {dialog.choices?.map((c) => (
                <button
                  key={c.value}
                  ref={c === primary ? okRef : undefined}
                  className={`btn ${c === primary ? 'btn-primary' : ''}`}
                  onClick={() => dialog.resolve(c.value)}
                >
                  {c.label}
                </button>
              ))}
              <button className="btn" onClick={cancel}>
                取消
              </button>
            </>
          ) : (
            <>
              {dialog.kind !== 'alert' && (
                <button className="btn" onClick={cancel}>
                  {dialog.cancelText ?? '取消'}
                </button>
              )}
              <button ref={okRef} className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`} onClick={ok}>
                {dialog.okText ?? '确定'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
