import { useEffect } from 'react'
import { Cpu, Database, Globe, Info, MessagesSquare, Palette, UserRoundKey, X } from 'lucide-react'
import { useUi } from '../../store/uiStore'
import { useHasUpdate } from '../../store/updateStore'
import ProviderSettings from './ProviderSettings'
import NetworkSettings from './NetworkSettings'
import OAuthSettings from './OAuthSettings'
import SessionSettings from './SessionSettings'
import AppearanceSettings from './AppearanceSettings'
import DataSettings from './DataSettings'
import AboutSettings from './AboutSettings'

const PAGES = [
  { id: 'provider', label: 'API配置', icon: Cpu, el: ProviderSettings },
  { id: 'oauth', label: 'OAuth登录配置', icon: UserRoundKey, el: OAuthSettings },
  { id: 'network', label: '网络环境', icon: Globe, el: NetworkSettings },
  { id: 'prompts', label: '会话', icon: MessagesSquare, el: SessionSettings },
  { id: 'appearance', label: '外观', icon: Palette, el: AppearanceSettings },
  { id: 'data', label: '数据', icon: Database, el: DataSettings },
  { id: 'about', label: '关于', icon: Info, el: AboutSettings }
] as const

export default function SettingsModal(): React.JSX.Element {
  const page = useUi((s) => s.settingsPage)
  const close = useUi((s) => s.closeSettings)
  const hasUpdate = useHasUpdate()
  const current = PAGES.find((p) => p.id === page) ?? PAGES[0]
  const Page = current.el

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !useUi.getState().dialog) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="settings">
        <nav className="settings-nav">
          <div className="settings-nav-title">设置</div>
          {PAGES.map((p) => (
            <button
              key={p.id}
              className={`settings-nav-item${p.id === current.id ? ' active' : ''}`}
              onClick={() => useUi.setState({ settingsPage: p.id })}
            >
              <p.icon size="1.05em" />
              <span>{p.label}</span>
              {p.id === 'about' && hasUpdate && <span className="update-dot" title="有新版本" />}
            </button>
          ))}
          <div className="spacer" />
          <div className="settings-nav-foot">
            <Info size="0.9em" /> 设置会自动保存
          </div>
        </nav>
        <section className="settings-body">
          <div className="settings-head">
            <h2>{current.label}</h2>
            <button className="icon-btn" onClick={close} title="关闭 (Esc)">
              <X size="1.2em" />
            </button>
          </div>
          <div className="settings-content">
            <Page />
          </div>
        </section>
      </div>
    </div>
  )
}
