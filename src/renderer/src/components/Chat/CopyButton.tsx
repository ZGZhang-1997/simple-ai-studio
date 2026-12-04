import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

export function CopyButton({ text, label }: { text: string; label?: string }): React.JSX.Element {
  const [done, setDone] = useState(false)
  return (
    <button
      className="mini-btn"
      title="复制"
      onClick={async () => {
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
