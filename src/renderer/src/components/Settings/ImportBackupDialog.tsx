import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { ImportOptions } from '@shared/backup'
import { errText, importBackup, useApp } from '../../store/appStore'
import { alertDialog, confirmDialog, useUi } from '../../store/uiStore'
import { useDismiss } from '../../lib/useDismiss'

const FOLDERS: [ImportOptions['folders'], string][] = [
  ['uncategorized', '会话归入未分类'],
  ['backup', '会话采用备份中的分类']
]
const EXISTING: [ImportOptions['existing'], string][] = [
  ['replace', '替换现有会话'],
  ['merge', '与现有会话合并']
]

/** 导入备份：选择导入的方式，再选择备份文件 */
export default function ImportBackupDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [options, setOptions] = useState<ImportOptions>({ folders: 'backup', existing: 'merge', settings: false })
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const asking = useUi((s) => !!s.dialog)
  const close = (): void => {
    if (!busy) onClose()
  }
  useDismiss(!asking, close)

  const run = async (): Promise<void> => {
    setBusy(true)
    try {
      const backup = await window.api.pickBackup()
      if (!backup) return
      if (!backup.tree.sessions.length) {
        await alertDialog('备份中没有会话。')
        return
      }
      const count = useApp.getState().tree.sessions.length
      if (options.existing === 'replace' && count) {
        const ok = await confirmDialog('替换现有会话', `现有会话会被放入回收站，共${count}个会话。`, {
          okText: '继续导入'
        })
        if (!ok) return
      }
      setImporting(true)
      const { imported, existing, failed } = await importBackup(backup, options)
      onClose()
      const parts = [
        (imported > 0 || !existing) && `${imported}个会话成功导入`,
        existing > 0 && `${existing}个会话已存在，没有重复导入`,
        failed > 0 && `${failed}个会话内容缺失，未能导入`
      ].filter(Boolean)
      await alertDialog(parts.join('，') + '。')
    } catch (e) {
      await alertDialog('导入失败', errText(e))
    } finally {
      setImporting(false)
      setBusy(false)
    }
  }

  const radios = <K extends 'folders' | 'existing'>(key: K, items: [ImportOptions[K], string][]): React.ReactNode => (
    <div className="radio-row">
      {items.map(([value, label]) => (
        <label key={value} className="radio">
          <input
            type="radio"
            name={`import-${key}`}
            checked={options[key] === value}
            onChange={() => setOptions((o) => ({ ...o, [key]: value }))}
          />
          {label}
        </label>
      ))}
    </div>
  )

  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog import-dialog">
        <div className="dialog-title">导入备份</div>
        <div className="field">
          <label>分类</label>
          {radios('folders', FOLDERS)}
        </div>
        <div className="field">
          <label>现有会话</label>
          {radios('existing', EXISTING)}
        </div>
        <label className="check-inline">
          <input
            type="checkbox"
            checked={options.settings}
            onChange={(e) => setOptions((o) => ({ ...o, settings: e.target.checked }))}
          />
          同时导入备份中的设置（不含 API Key）
        </label>
        <div className="field-hint">导入前会自动把当前数据备份到数据目录旁的 backups 文件夹。</div>
        <div className="dialog-actions">
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn btn-primary" disabled={busy} autoFocus onClick={() => void run()}>
            {importing ? '正在导入…' : '选择备份文件'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
