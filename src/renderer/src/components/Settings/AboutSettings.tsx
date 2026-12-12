import { useEffect } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { markUpdateSeen, useApp } from '../../store/appStore'
import { askRestart, checkForUpdate, downloadUpdate, useUpdate } from '../../store/updateStore'

const mb = (n: number): string => (n / 1048576).toFixed(1)

function UpdateStatus(): React.JSX.Element | null {
  const { phase, next, received, total, error } = useUpdate()
  const open = (url: string): void => void window.api.openExternal(url)

  if (phase === 'idle') return null
  if (phase === 'checking') return <div className="update-line">正在检查更新…</div>
  if (phase === 'latest') {
    return (
      <div className="test-result info">
        <CheckCircle2 size="1em" />
        <span>当前版本已是最新</span>
      </div>
    )
  }
  if (!next) {
    return (
      <div className="test-result fail">
        <XCircle size="1em" />
        <span>检查更新失败：{error}</span>
      </div>
    )
  }

  const notes = (
    <button className="link-btn" onClick={() => open(next.page)}>
      更新说明
    </button>
  )
  if (phase === 'downloading' || phase === 'extracting') {
    const pct = total ? Math.min(100, (received / total) * 100) : 0
    return (
      <div className="update-progress">
        <div className="update-line">
          <span>{phase === 'extracting' ? `正在解压新版本 ${next.version}…` : `正在下载新版本 ${next.version}`}</span>
          <span className="update-size">{total ? `${mb(received)} / ${mb(total)} MB` : ''}</span>
        </div>
        <div className="progress">
          <div className="progress-bar" style={{ width: `${phase === 'extracting' ? 100 : pct}%` }} />
        </div>
      </div>
    )
  }
  if (phase === 'ready') {
    return (
      <div className="update-line">
        <span>新版本 {next.version} 已下载完成</span>
        <button className="btn btn-primary" onClick={() => void askRestart()}>
          重启并更新
        </button>
        {notes}
      </div>
    )
  }
  // 有新版本（或下载失败，可重试）
  const action = next.blocker ? (
    <button className="btn btn-primary" onClick={() => open(next.page)}>
      前往下载页
    </button>
  ) : next.hasAsset ? (
    <button className="btn btn-primary" onClick={() => void downloadUpdate()}>
      {next.downloaded > 0 ? '继续下载' : phase === 'error' ? '重新下载' : '下载'}
    </button>
  ) : null
  return (
    <>
      <div className="update-line">
        <span>有新版本 {next.version}</span>
        {action}
        {notes}
        {action && next.downloaded > 0 && next.size > 0 && (
          <span className="update-size">
            已下载 {mb(next.downloaded)} / {mb(next.size)} MB
          </span>
        )}
      </div>
      {phase === 'error' && (
        <div className="test-result fail">
          <XCircle size="1em" />
          <span>{error}</span>
        </div>
      )}
      {next.blocker && <div className="field-hint">无法在程序中自动更新：{next.blocker}。</div>}
      {!next.blocker && !next.hasAsset && (
        <div className="field-hint">本系统的安装包还在上传中，请过几分钟再检查。</div>
      )}
    </>
  )
}

export default function AboutSettings(): React.JSX.Element {
  const version = useApp((s) => s.version)
  const phase = useUpdate((s) => s.phase)
  // 看过「关于」：这个新版本不再显示红点
  const newVersion = useUpdate((s) => s.next?.version)
  useEffect(() => {
    if (newVersion) markUpdateSeen(newVersion)
  }, [newVersion])
  const busy = phase === 'checking' || phase === 'downloading' || phase === 'extracting'
  return (
    <div className="form">
      <div className="card">
        <div className="about">
          <div className="about-name">Simple AI Studio</div>
          <div className="about-ver">版本 {version}</div>
          <div className="field-hint">简洁、轻量的大模型聊天桌面程序。</div>
        </div>
      </div>
      <div className="card">
        <div className="card-title-row">
          <div className="card-title">更新</div>
          <button className="btn" disabled={busy} onClick={() => void checkForUpdate()}>
            检查更新
          </button>
        </div>
        <UpdateStatus />
        <div className="field-hint">启动时会自动检查一次。新版本从 GitHub 下载，使用「网络环境」中的代理设置。</div>
      </div>
    </div>
  )
}
