import { useApp } from '../../store/appStore'

export default function AboutSettings(): React.JSX.Element {
  const version = useApp((s) => s.version)
  return (
    <div className="form">
      <div className="card">
        <div className="about">
          <div className="about-name">Simple AI Studio</div>
          <div className="about-ver">版本 {version}</div>
          <div className="field-hint">简洁、轻量的大模型聊天桌面程序。</div>
        </div>
      </div>
    </div>
  )
}
