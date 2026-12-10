import { useState } from 'react'
import { ClipboardPaste, Download, FileUp, FolderOpen, Upload } from 'lucide-react'
import type { TrashRetention } from '@shared/types'
import {
  parseAiStudioMarkdown,
  parseCherryMarkdown,
  parseDeepSeekExport,
  type ImportedChat,
  type ImportSource
} from '@shared/chatImport'
import {
  expiredTrash,
  flushAll,
  errText,
  importChats,
  openTab,
  purgeExpiredTrash,
  RETENTION_OPTIONS,
  updateSettings,
  useApp
} from '../../store/appStore'
import { alertDialog, confirmDialog, showToast, useUi } from '../../store/uiStore'

const SOURCES: { value: ImportSource; label: string }[] = [
  { value: 'aistudio', label: 'Google AI Studio' },
  { value: 'deepseek', label: 'DeepSeek网页版' },
  { value: 'cherry', label: 'Cherry Studio' }
]

/** 上次选择的来源（关闭设置后再打开时保持） */
let lastSource: ImportSource = 'aistudio'

/** 从其他程序导入会话：Google AI Studio 粘贴复制的内容，DeepSeek 网页版选择 .zip，Cherry Studio 选择 .md */
function ChatImport(): React.JSX.Element {
  const [source, setSource] = useState<ImportSource>(lastSource)
  const [text, setText] = useState('')
  /** 导入结果；只导入了一个会话时可以打开 */
  const [done, setDone] = useState<{ message: string; id?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (chats: ImportedChat[]): Promise<void> => {
    const ids = await importChats(chats, source)
    if (chats.length === 1) {
      setDone({ message: `已导入「${chats[0].title}」，共 ${chats[0].turns.length} 轮对话`, id: ids[0] })
    } else {
      setDone({ message: `已导入 ${chats.length} 个会话` })
    }
  }

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    try {
      await work()
    } catch (e) {
      await alertDialog('导入失败', errText(e))
    } finally {
      setBusy(false)
    }
  }

  const importAiStudio = (): Promise<void> =>
    run(async () => {
      const chat = parseAiStudioMarkdown(text)
      if (!chat) {
        await alertDialog(
          '无法导入',
          '没有识别到会话内容。请粘贴在 Google AI Studio 中用「Copy as markdown」复制的整段会话（其中包含「## You」和「## AI Studio」）。'
        )
        return
      }
      await save([chat])
      setText('')
    })

  const importDeepSeek = (): Promise<void> =>
    run(async () => {
      const file = await window.api.pickImportZip()
      if (!file) return
      const chats = parseDeepSeekExport(file.files)
      if (!chats) {
        await alertDialog(
          '无法导入',
          `「${file.name}」中没有识别到会话。请选择在 DeepSeek 网页版「数据管理」中导出的 .zip 文件。`
        )
        return
      }
      await save(chats)
    })

  const importCherry = (): Promise<void> =>
    run(async () => {
      const files = await window.api.pickImportMarkdown()
      if (!files) return
      const chats: ImportedChat[] = []
      const failed: string[] = []
      for (const f of files) {
        const chat = parseCherryMarkdown(f.text, f.name)
        if (chat) chats.push(chat)
        else failed.push(f.name)
      }
      // 能识别的照常导入，再提示无法识别的文件
      if (chats.length) await save(chats)
      if (failed.length) {
        await alertDialog(
          chats.length ? '部分文件无法导入' : '无法导入',
          `${failed.map((n) => `「${n}」`).join('')}中没有识别到会话。请选择在 Cherry Studio 中用「导出为 Markdown」导出的 .md 文件。`
        )
      }
    })

  return (
    <div className="card">
      <div className="card-title">从他处导入会话</div>
      <div className="field">
        <label>来源</label>
        <select
          className="select import-source"
          value={source}
          disabled={busy}
          onChange={(e) => {
            lastSource = e.target.value as ImportSource
            setSource(lastSource)
            setDone(null)
          }}
        >
          {SOURCES.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {source === 'aistudio' && (
        <div className="field">
          <div className="field-hint">
            在 Google AI Studio 中打开会话，用「Copy as markdown」复制整段会话，粘贴到下面。
          </div>
          <textarea
            className="input import-text"
            placeholder="粘贴到这里"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              if (e.target.value) setDone(null)
            }}
            spellCheck={false}
          />
        </div>
      )}
      {source === 'deepseek' && (
        <div className="field-hint">
          在 DeepSeek 网页版中点击「系统设置」，在「数据管理」的「导出所有历史对话」中点击「下载」，得到一个 .zip
          文件，其中的所有会话都会导入。
        </div>
      )}
      {source === 'cherry' && (
        <div className="field-hint">
          在 Cherry Studio 中右键点击会话，选择「导出」→「导出为 Markdown」，得到一个 .md 文件。
        </div>
      )}

      <div className="row-actions">
        {source === 'aistudio' && (
          <button className="btn btn-primary" disabled={!text.trim() || busy} onClick={() => void importAiStudio()}>
            <ClipboardPaste size="1em" /> 导入
          </button>
        )}
        {source === 'deepseek' && (
          <button className="btn btn-primary" disabled={busy} onClick={() => void importDeepSeek()}>
            <FileUp size="1em" /> 选择 .zip 文件
          </button>
        )}
        {source === 'cherry' && (
          <button className="btn btn-primary" disabled={busy} onClick={() => void importCherry()}>
            <FileUp size="1em" /> 选择 .md 文件
          </button>
        )}
        {done && (
          <>
            <span className="import-done">{done.message}</span>
            {done.id && (
              <button
                className="btn"
                onClick={() => {
                  useUi.getState().closeSettings()
                  void openTab(done.id!)
                }}
              >
                打开
              </button>
            )}
          </>
        )}
      </div>
      <div className="field-hint">导入的会话放在「未分类」中。</div>
    </div>
  )
}

export default function DataSettings(): React.JSX.Element {
  const dataDir = useApp((s) => s.dataDir)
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

      <ChatImport />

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
        </div>
      </div>
    </div>
  )
}
