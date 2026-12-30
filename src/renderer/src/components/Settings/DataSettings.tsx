import { useState } from 'react'
import { ClipboardPaste, Download, FileUp, FolderOpen, Upload } from 'lucide-react'
import type { TrashRetention } from '@shared/types'
import {
  parseAiStudioMarkdown,
  parseChatboxExport,
  parseCherryMarkdown,
  parseDeepSeekExport,
  type ImportedChat,
  type ImportSource,
  type ZipSource
} from '@shared/chatImport'
import {
  expiredTrash,
  errText,
  importChats,
  purgeExpiredTrash,
  RETENTION_OPTIONS,
  updateSettings,
  useApp
} from '../../store/appStore'
import { alertDialog, confirmDialog } from '../../store/uiStore'
import ExportBackupDialog from './ExportBackupDialog'
import ImportBackupDialog from './ImportBackupDialog'

const SOURCES: { value: ImportSource; label: string }[] = [
  { value: 'aistudio', label: 'Google AI Studio' },
  { value: 'deepseek', label: 'DeepSeek网页版' },
  { value: 'cherry', label: 'Cherry Studio' },
  { value: 'chatbox', label: 'Chatbox' }
]

/** 从 .zip 文件导入的来源：解析的函数，以及选错文件时的说明 */
const ZIP_IMPORTS: Record<ZipSource, { parse: typeof parseDeepSeekExport; hint: string }> = {
  deepseek: { parse: parseDeepSeekExport, hint: '请选择在 DeepSeek 网页版「数据管理」中导出的 .zip 文件。' },
  chatbox: {
    parse: parseChatboxExport,
    hint: '请选择在 Chatbox「数据与备份」中导出的 .zip 文件，导出时格式选「当前格式」。'
  }
}

/** 上次选择的来源（关闭设置后再打开时保持） */
let lastSource: ImportSource = 'aistudio'

/** 从其他程序导入会话：Google AI Studio 粘贴复制的内容，DeepSeek 网页版和 Chatbox 选择 .zip，Cherry Studio 选择 .md */
function ChatImport(): React.JSX.Element {
  const [source, setSource] = useState<ImportSource>(lastSource)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  /** 导入能识别的会话，再弹窗告知成功和未能导入的个数 */
  const save = async (chats: ImportedChat[], failed: number): Promise<void> => {
    if (chats.length) await importChats(chats, source)
    const parts = [
      chats.length > 0 && `${chats.length}个会话成功导入`,
      failed > 0 && `${failed}个会话未能成功导入`
    ].filter(Boolean)
    await alertDialog(parts.length ? parts.join('，') + '。' : '文件中没有可以导入的对话。')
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
      await save(chat ? [chat] : [], chat ? 0 : 1)
      if (chat) setText('')
    })

  const importZip = (from: ZipSource): Promise<void> =>
    run(async () => {
      const file = await window.api.pickImportZip(from)
      if (!file) return
      const { parse, hint } = ZIP_IMPORTS[from]
      const result = parse(file.files)
      // 不是从这个来源导出的文件
      if (!result) {
        await alertDialog('无法导入', `「${file.name}」中没有会话文件。${hint}`)
        return
      }
      await save(result.chats, result.failed)
    })

  const importCherry = (): Promise<void> =>
    run(async () => {
      const files = await window.api.pickImportMarkdown()
      if (!files) return
      const chats = files.map((f) => parseCherryMarkdown(f.text, f.name)).filter((c): c is ImportedChat => !!c)
      await save(chats, files.length - chats.length)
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
            onChange={(e) => setText(e.target.value)}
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
      {source === 'chatbox' && (
        <div className="field-hint">
          在 Chatbox「设置 → 数据与备份」中点击「导出数据」，得到一个 .zip 文件，其中的会话都会导入（不含图片和文件）。
        </div>
      )}

      <div className="row-actions">
        {source === 'aistudio' && (
          <button className="btn btn-primary" disabled={!text.trim() || busy} onClick={() => void importAiStudio()}>
            <ClipboardPaste size="1em" /> 导入
          </button>
        )}
        {(source === 'deepseek' || source === 'chatbox') && (
          <button className="btn btn-primary" disabled={busy} onClick={() => void importZip(source)}>
            <FileUp size="1em" /> 选择 .zip 文件
          </button>
        )}
        {source === 'cherry' && (
          <button className="btn btn-primary" disabled={busy} onClick={() => void importCherry()}>
            <FileUp size="1em" /> 选择 .md 文件
          </button>
        )}
      </div>
      <div className="field-hint">导入的会话放在「未分类」中。</div>
    </div>
  )
}

export default function DataSettings(): React.JSX.Element {
  const dataDir = useApp((s) => s.dataDir)
  const retention = useApp((s) => s.settings.trash.retention)
  const [dialog, setDialog] = useState<'export' | 'import' | null>(null)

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
          <button className="btn" onClick={() => setDialog('export')}>
            <Upload size="1em" /> 导出备份
          </button>
          <button className="btn" onClick={() => setDialog('import')}>
            <Download size="1em" /> 导入备份
          </button>
        </div>
        {dialog === 'export' && <ExportBackupDialog onClose={() => setDialog(null)} />}
        {dialog === 'import' && <ImportBackupDialog onClose={() => setDialog(null)} />}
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
