import { useState } from 'react'
import type { ReplyImage as ReplyImageData } from '@shared/types'
import { saveImageData } from '../../lib/diagrams'
import { DownloadButton, WideButton } from './DiagramBlock'

/** 模型生成的图片：默认较窄，可加宽，可下载 */
export default function ReplyImage({ img, index }: { img: ReplyImageData; index: number }): React.JSX.Element {
  const [wide, setWide] = useState(false)
  return (
    <div className={`reply-image${wide ? ' wide' : ''}`}>
      <img src={`data:${img.mimeType};base64,${img.data}`} alt={`图片 ${index + 1}`} draggable={false} />
      <div className="image-actions">
        <WideButton wide={wide} onToggle={() => setWide((v) => !v)} />
        <DownloadButton onSave={() => saveImageData(img.mimeType, img.data)} />
      </div>
    </div>
  )
}
