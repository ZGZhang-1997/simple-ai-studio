import { useState } from 'react'
import { Minimize2, MoveHorizontal } from 'lucide-react'
import type { ReplyImage as ReplyImageData } from '@shared/types'
import { saveImageData } from '../../lib/diagrams'
import { DownloadButton } from './DiagramBlock'

/** 模型生成的图片：默认较窄，可加宽，可下载 */
export default function ReplyImage({ img, index }: { img: ReplyImageData; index: number }): React.JSX.Element {
  const [wide, setWide] = useState(false)
  return (
    <div className={`reply-image${wide ? ' wide' : ''}`}>
      <img src={`data:${img.mimeType};base64,${img.data}`} alt={`图片 ${index + 1}`} draggable={false} />
      <div className="image-actions">
        <button className="mini-btn" title={wide ? '恢复默认宽度' : '加宽显示'} onClick={() => setWide((v) => !v)}>
          {wide ? <Minimize2 size="1em" /> : <MoveHorizontal size="1em" />}
          <span>{wide ? '还原' : '加宽'}</span>
        </button>
        <DownloadButton onSave={() => saveImageData(img.mimeType, img.data)} />
      </div>
    </div>
  )
}
