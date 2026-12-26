import { useState } from 'react'
import { X } from 'lucide-react'
import type { ModelInfo } from '@shared/types'
import RenameInput from '../common/RenameInput'

/** 备注的最长字数 */
const NOTE_MAX = 20

/** 「模型列表」中选好的一个模型：可以写备注、不再使用 */
export default function ChosenModel({
  model,
  onNote,
  onRemove
}: {
  model: ModelInfo
  onNote: (note: string | undefined) => void
  onRemove: () => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  return (
    <div className="model-item">
      <span className="model-name">{model.name}</span>
      <span className="model-id">{model.id}</span>
      {model.note && !editing && (
        <span className="model-note" title={model.note}>
          {model.note}
        </span>
      )}
      <span className="spacer" />
      {model.custom && <span className="model-tag">手动添加</span>}
      {editing && (
        <RenameInput
          className="rename-input model-note-input"
          initial={model.note ?? ''}
          maxLength={NOTE_MAX}
          placeholder={`备注，最多 ${NOTE_MAX} 字`}
          onDone={(v) => {
            setEditing(false)
            if (v !== null) onNote(v.trim().slice(0, NOTE_MAX) || undefined)
          }}
        />
      )}
      <button
        className="mini-btn"
        title={editing ? undefined : model.note ? '修改备注' : '添加备注'}
        // 编辑时点它相当于确定：保持焦点，由输入框失去焦点时保存
        onMouseDown={(e) => editing && e.preventDefault()}
        onClick={() => (editing ? (document.activeElement as HTMLElement | null)?.blur() : setEditing(true))}
      >
        <span>备注</span>
      </button>
      <button className="icon-btn" title={model.custom ? '删除这个手动添加的模型' : '不再使用'} onClick={onRemove}>
        <X size="0.95em" />
      </button>
    </div>
  )
}
