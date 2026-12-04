import { Monitor, Moon, Sun } from 'lucide-react'
import { DEFAULT_PLANTUML_SERVER } from '@shared/defaults'
import type { ThemeMode } from '@shared/types'
import { updateSettings, useApp } from '../../store/appStore'

const THEMES: { v: ThemeMode; label: string; icon: typeof Sun }[] = [
  { v: 'light', label: '浅色', icon: Sun },
  { v: 'dark', label: '深色', icon: Moon },
  { v: 'system', label: '跟随系统', icon: Monitor }
]

export default function AppearanceSettings(): React.JSX.Element {
  const appearance = useApp((s) => s.settings.appearance)
  const diagrams = useApp((s) => s.settings.diagrams)
  const setDiagrams = (patch: Partial<typeof diagrams>): void =>
    updateSettings((s) => ({ ...s, diagrams: { ...s.diagrams, ...patch } }))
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
      <div className="card">
        <div className="card-title">图表渲染</div>
        <div className="field-hint">
          {'回复中的 Mermaid、Graphviz、D2、SVG、HTML、Vega-Lite、TikZ、PGFPlots、Typst 代码默认显示渲染结果，在本机渲染。' +
            'Asymptote 需要本机安装 Asymptote。'}
        </div>
        <label className="param-row check-row">
          <div className="param-label">
            <span>PlantUML 在线渲染</span>
            <span className="param-hint">PlantUML 无法在程序内离线渲染。开启后会把 PlantUML 代码发送到下面的服务器生成图片。</span>
          </div>
          <input
            type="checkbox"
            className="switch"
            checked={diagrams.plantumlOnline}
            onChange={(e) => setDiagrams({ plantumlOnline: e.target.checked })}
          />
        </label>
        {diagrams.plantumlOnline && (
          <div className="field">
            <label>PlantUML 服务器</label>
            <input
              className="input"
              placeholder={DEFAULT_PLANTUML_SERVER}
              value={diagrams.plantumlServer}
              onChange={(e) => setDiagrams({ plantumlServer: e.target.value })}
              onBlur={() => !diagrams.plantumlServer.trim() && setDiagrams({ plantumlServer: DEFAULT_PLANTUML_SERVER })}
              spellCheck={false}
            />
            <div className="field-hint">默认是 PlantUML 官方服务器，也可以填写自己部署的 PlantUML Server。</div>
          </div>
        )}
      </div>
    </div>
  )
}
