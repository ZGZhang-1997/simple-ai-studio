import { useState } from 'react'
import { ClipboardPaste, Download, FolderOpen, Upload } from 'lucide-react'
import type { TrashRetention } from '@shared/types'
import { parseAiStudioMarkdown } from '@shared/aiStudioImport'
import { IS_MAC } from '../../lib/platform'
import {
  expiredTrash,
  flushAll,
  importChat,
  openTab,
  purgeExpiredTrash,
  RETENTION_OPTIONS,
  updateSettings,
  useApp
} from '../../store/appStore'
import { alertDialog, confirmDialog, showToast, useUi } from '../../store/uiStore'

/** 粘贴 Google AI Studio 中「Copy as markdown」复制的会话并导入 */
function AiStudioImport(): React.JSX.Element {
  const [text, setText] = useState('')
  const [done, setDone] = useState<{ id: string; title: string; turns: number } | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (): Promise<void> => {
    const chat = parseAiStudioMarkdown(text)
    if (!chat) {
      await alertDialog(
        '无法导入',
        '没有识别到会话内容。请粘贴在 Google AI Studio 中用「Copy as markdown」复制的整段会话（其中包含「## You」和「## AI Studio」）。'
      )
      return
    }
    setBusy(true)
    try {
      const id = await importChat(chat)
      setDone({ id, title: chat.title, turns: chat.turns.length })
      setText('')
    } catch (e) {
      await alertDialog('导入失败', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <div className="card-title">从 Google AI Studio 导入会话</div>
      <div className="field">
        <textarea
          className="input import-text"
          placeholder="在 Google AI Studio 中打开会话，用「Copy as markdown」复制整段会话，粘贴到这里"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            if (e.target.value) setDone(null)
          }}
          spellCheck={false}
        />
        <div className="field-hint">
          导入的会话放在「未分类」中。复制的内容只有提问和回答，思考过程、所用模型和联网搜索的来源不会导入。
        </div>
      </div>
      <div className="row-actions">
        <button className="btn btn-primary" disabled={!text.trim() || busy} onClick={() => void run()}>
          <ClipboardPaste size="1em" /> 导入
        </button>
        {done && (
          <>
            <span className="import-done">
              已导入「{done.title}」，共 {done.turns} 轮对话
            </span>
            <button
              className="btn"
              onClick={() => {
                useUi.getState().closeSettings()
                void openTab(done.id)
              }}
            >
              打开
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export default function DataSettings(): React.JSX.Element {
  const dataDir = useApp((s) => s.dataDir)
  const count = useApp((s) => s.tree.sessions.length)
  const retention = useApp((s) => s.settings.trash.retention)

  const changeRetention = async (v: TrashRetention): Promise<void> => {
    const n = expiredTrash(v).length
    if (n > 0) {
      const ok = await confirmDialog(
        '更改保存时间',
        `回收站中有 ${n} 项已超过新的保存时间，更改后会立即被彻底删除，无法恢复。是否继续？`,
        { danger: true, okText: '更改并删除' }
      )
      if (!ok) return
    }
    updateSettings((s) => ({ ...s, trash: { ...s.trash, retention: v } }))
    await purgeExpiredTrash()
  }

  return (
    <div className="form">
      <div className="card">
        <div className="card-title">本地数据</div>
        <div className="field">
          <label>数据目录</label>
          <div className="input-group">
            <input className="input" readOnly value={dataDir} />
            <button className="btn" onClick={() => void window.api.openDataDir()}>
              <FolderOpen size="1em" /> 打开
            </button>
          </div>
          {IS_MAC ? (
            <div className="field-hint">
              共 {count} 个会话。所有数据都在上面的文件夹中，与程序分开存放：更新时直接用新版程序替换旧版即可，会话不受影响。
              换电脑时可用下方的「导出备份」和「导入备份」。
            </div>
          ) : (
            <div className="field-hint">
              共 {count} 个会话。所有数据都在程序文件夹的 UserData 中，移动或备份时请带上整个程序文件夹。
              更新时把新版压缩包解压覆盖到原文件夹即可；不要先删除旧文件夹，否则会话会一起被删除。
            </div>
          )}
        </div>
        <div className="row-actions">
          <button
            className="btn"
            onClick={async () => {
              await flushAll()
              try {
                const p = await window.api.exportBackup()
                if (p) showToast('备份已导出')
              } catch (e) {
                await alertDialog('导出失败', (e as Error).message)
              }
            }}
          >
            <Upload size="1em" /> 导出备份
          </button>
          <button
            className="btn"
            onClick={async () => {
              const ok = await confirmDialog(
                '导入备份',
                '导入会用备份文件替换当前所有会话与设置（API Key 保留）。导入前会自动把当前数据备份到数据目录旁的 backups 文件夹。是否继续？',
                { okText: '选择文件' }
              )
              if (!ok) return
              await flushAll()
              try {
                if (await window.api.importBackup()) location.reload()
              } catch (e) {
                await alertDialog('导入失败', (e as Error).message)
              }
            }}
          >
            <Download size="1em" /> 导入备份
          </button>
        </div>
        <div className="field-hint">备份文件不包含 API Key 和随提问发送的文件。</div>
      </div>

      <AiStudioImport />

      <div className="card">
        <div className="card-title">回收站</div>
        <div className="field">
          <label>保存时间</label>
          <select
            className="select retention-select"
            value={retention}
            onChange={(e) => void changeRetention(e.target.value as TrashRetention)}
          >
            {RETENTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="field-hint">删除的会话和文件夹先进入回收站，超过保存时间后自动彻底删除。</div>
        </div>
      </div>
    </div>
  )
}
