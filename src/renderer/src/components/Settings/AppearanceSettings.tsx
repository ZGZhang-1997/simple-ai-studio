import { Monitor, Moon, Sun } from 'lucide-react'
import type { ThemeMode } from '@shared/types'
import { updateSettings, useApp } from '../../store/appStore'

const THEMES: { v: ThemeMode; label: string; icon: typeof Sun }[] = [
  { v: 'light', label: '浅色', icon: Sun },
  { v: 'dark', label: '深色', icon: Moon },
  { v: 'system', label: '跟随系统', icon: Monitor }
]

export default function AppearanceSettings(): React.JSX.Element {
  const appearance = useApp((s) => s.settings.appearance)
  const set = (patch: Partial<typeof appearance>): void =>
    updateSettings((s) => ({ ...s, appearance: { ...s.appearance, ...patch } }))

  return (
    <div className="form">
      <div className="card">
        <div className="card-title">主题</div>
        <div className="theme-cards">
          {THEMES.map((t) => (
            <button
              key={t.v}
              className={`theme-card${appearance.theme === t.v ? ' active' : ''}`}
              onClick={() => set({ theme: t.v })}
            >
              <t.icon size="1.4em" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="card-title-row">
          <div className="card-title">字号</div>
          <span className="font-value">{appearance.fontSize}px</span>
        </div>
        <div className="font-row">
          <span style={{ fontSize: 12 }}>A</span>
          <input
            type="range"
            className="slider"
            min={12}
            max={20}
            step={1}
            value={appearance.fontSize}
            onChange={(e) => set({ fontSize: Number(e.target.value) })}
          />
          <span style={{ fontSize: 20 }}>A</span>
          <button className="btn" onClick={() => set({ fontSize: 14 })}>
            重置
          </button>
        </div>
        <div className="field-hint">调整整个界面（侧边栏、对话、设置）的文字大小。</div>
      </div>
    </div>
  )
}
