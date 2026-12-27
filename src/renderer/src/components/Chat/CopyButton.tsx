import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

interface Props {
  text: string
  label?: string
  title?: string
}

export function CopyButton({ text, label, title = '复制' }: Props): React.JSX.Element {
  const [done, setDone] = useState(false)
  const [width, setWidth] = useState<number>()
  return (
    <button
      className="mini-btn"
      title={title}
      // 显示「已复制」时不变窄，旁边的按钮不移动
      style={done ? { minWidth: width } : undefined}
      onClick={async (e) => {
        setWidth(e.currentTarget.getBoundingClientRect().width)
        await navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1200)
      }}
    >
      {done ? <Check size="1em" /> : <Copy size="1em" />}
      {label && <span>{done ? '已复制' : label}</span>}
    </button>
  )
}
