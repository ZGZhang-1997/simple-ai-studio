import { create } from 'zustand'
import { confirmDialog } from './uiStore'
import { useApp } from './appStore'

/** 检查到的新版本 */
export interface NewVersion {
  version: string
  /** Release 页面 */
  page: string
  /** 本系统的安装包是否已上传 */
  hasAsset: boolean
  /** 安装包大小 */
  size: number
  /** 未下载完、可继续下载的字节数 */
  downloaded: number
  /** 不能自动替换的原因；空字符串表示可以 */
  blocker: string
}

interface UpdateState {
  phase: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'extracting' | 'ready' | 'error'
  /** 新版本；检查失败或已是最新时为 null。下载失败时保留，以便重试 */
  next: NewVersion | null
  received: number
  total: number
  error: string
}

export const useUpdate = create<UpdateState>(() => ({
  phase: 'idle',
  next: null,
  received: 0,
  total: 0,
  error: ''
}))

/** 是否有还没在 设置 → 关于 中看过的新版本（在「设置」「关于」上显示红点） */
export function useHasUpdate(): boolean {
  const version = useUpdate((s) => s.next?.version)
  const seen = useApp((s) => s.settings.ui.seenUpdate)
  return !!version && version !== seen
}

const busy = (): boolean => ['checking', 'downloading', 'extracting'].includes(useUpdate.getState().phase)

export async function checkForUpdate(): Promise<void> {
  if (busy()) return
  const prev = useUpdate.getState()
  useUpdate.setState({ phase: 'checking', error: '' })
  const r = await window.api.checkUpdate()
  if (r.status === 'latest') useUpdate.setState({ phase: 'latest', next: null })
  else if (r.status === 'error') useUpdate.setState({ phase: 'error', next: null, error: r.error })
  else {
    const { status: _s, ...next } = r
    // 同一版本已下载好：保持「已下载」
    const ready = prev.phase === 'ready' && prev.next?.version === r.version
    useUpdate.setState({ phase: ready ? 'ready' : 'available', next })
  }
}

export async function downloadUpdate(): Promise<void> {
  if (busy()) return
  const next = useUpdate.getState().next
  if (!next) return
  // 继续下载时进度条从已下载的位置开始
  useUpdate.setState({ phase: 'downloading', received: next.downloaded, total: next.size, error: '' })
  const off = window.api.onUpdateProgress((p) =>
    useUpdate.setState({
      phase: p.phase === 'extract' ? 'extracting' : 'downloading',
      received: p.received,
      total: p.total
    })
  )
  const r = await window.api.downloadUpdate()
  off()
  if (!r.ok) {
    useUpdate.setState({ phase: 'error', error: r.error, next: { ...next, downloaded: r.downloaded } })
    return
  }
  useUpdate.setState({ phase: 'ready' })
  await askRestart()
}

export async function askRestart(): Promise<void> {
  const yes = await confirmDialog('下载已完成，是否重启程序以更新？', undefined, { okText: '是', cancelText: '否' })
  if (yes) await installUpdate()
}

export async function installUpdate(): Promise<void> {
  const err = await window.api.installUpdate()
  if (err) useUpdate.setState({ phase: 'error', error: err })
}
