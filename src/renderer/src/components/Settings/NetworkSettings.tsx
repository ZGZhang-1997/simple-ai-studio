import { useState } from 'react'
import { CheckCircle2, LoaderCircle, XCircle } from 'lucide-react'
import type { NetworkExit, ProxyMode } from '@shared/types'
import { updateSettings, useApp } from '../../store/appStore'
import { showToast } from '../../store/uiStore'

const MODES: [ProxyMode, string][] = [
  ['system', '使用系统代理（推荐）'],
  ['direct', '不使用代理'],
  ['custom', '自定义代理']
]

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['zh-CN'], { type: 'region' }).of(code) ?? code
  } catch {
    return code || '未知地区'
  }
}

export default function NetworkSettings(): React.JSX.Element {
  const proxy = useApp((s) => s.settings.proxy)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ proxy: typeof proxy; exit: NetworkExit } | null>(null)

  const test = async (): Promise<void> => {
    setTesting(true)
    setResult(null)
    try {
      setResult({ proxy, exit: await window.api.testNetwork(proxy) })
    } catch (e) {
      showToast(`测试失败：${(e as Error).message}`)
    } finally {
      setTesting(false)
    }
  }

  // 测试后又改了代理设置：旧结果不再适用
  const exit = result?.proxy === proxy ? result.exit : null

  return (
    <div className="form">
      <div className="card">
        <div className="card-title">代理</div>
        <div className="radio-row">
          {MODES.map(([v, label]) => (
            <label key={v} className="radio">
              <input
                type="radio"
                checked={proxy.mode === v}
                onChange={() => updateSettings((s) => ({ ...s, proxy: { ...s.proxy, mode: v } }))}
              />
              {label}
            </label>
          ))}
        </div>
        {proxy.mode === 'custom' && (
          <div className="field">
            <input
              className="input"
              placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890"
              value={proxy.url}
              onChange={(e) => updateSettings((s) => ({ ...s, proxy: { ...s.proxy, url: e.target.value } }))}
              spellCheck={false}
            />
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title-row">
          <div className="card-title">测试当前网络环境</div>
          <button className="btn" onClick={test} disabled={testing}>
            {testing && <LoaderCircle className="spin" size="1em" />} {testing ? '测试中…' : '测试'}
          </button>
        </div>
        <div className="field-hint">查询出口 IP 和地区（部分大模型提供方对于出口IP地区有要求）</div>
        {exit && (
          <>
            <div className={`test-result ${exit.ok ? 'info' : 'fail'}`}>
              {exit.ok ? <CheckCircle2 size="1em" /> : <XCircle size="1em" />}
              <span>出口：{exit.ok ? `${countryName(exit.country)}，${exit.ip}` : `查询失败，${exit.error}`}</span>
            </div>
            <div className="field-hint">代理按规则分流时，访问不同网站的出口可能不同。</div>
          </>
        )}
      </div>
    </div>
  )
}
