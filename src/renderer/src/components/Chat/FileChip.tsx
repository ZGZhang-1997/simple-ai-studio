import { File, FileImage, FileMusic, FileText, FileVideoCamera, X } from 'lucide-react'
import type { AttachmentKind } from '@shared/types'
import { fmtSize } from '@shared/attachments'

const ICONS: Record<AttachmentKind, typeof File> = {
  text: FileText,
  pdf: FileText,
  office: File,
  image: FileImage,
  audio: FileMusic,
  video: FileVideoCamera
}

/** 文件标签：图标、文件名、大小；待发送的可移除，已发送的可点击打开 */
export default function FileChip({
  name,
  size,
  kind,
  warn,
  onRemove,
  onOpen
}: {
  name: string
  size: number
  kind: AttachmentKind
  /** 当前模型不支持时的说明 */
  warn?: string
  onRemove?: () => void
  onOpen?: () => void
}): React.JSX.Element {
  const Icon = ICONS[kind] ?? File
  return (
    <span
      className={`file-chip${warn ? ' warn' : ''}${onOpen ? ' clickable' : ''}`}
      title={warn ? `${warn}\n${name}` : onOpen ? `${name}（点击打开预览）` : name}
      onClick={(e) => {
        if (!onOpen) return
        e.stopPropagation()
        onOpen()
      }}
    >
      <Icon className="file-chip-icon" size="1.05em" />
      <span className="file-chip-name">{name}</span>
      <span className="file-chip-size">{fmtSize(size)}</span>
      {onRemove && (
        <button
          className="file-chip-remove"
          title="移除"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <X size="0.95em" />
        </button>
      )}
    </span>
  )
}
