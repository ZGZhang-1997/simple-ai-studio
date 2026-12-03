import { useState } from 'react'
import { CheckCircle2, LoaderCircle, XCircle } from 'lucide-react'
import { providerMeta } from '@shared/providers'
import type { NetworkReport, ProxyMode } from '@shared/types'
import { updateSettings, useApp } from '../../store/appStore'
import { showToast } from '../../store/uiStore'

const MODES: [ProxyMode, string][] = [
  ['system', '使用系统代理'],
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

function Row({ label, ok, text }: { label: string; ok: boolean; text: string }): React.JSX.Element {
  return (
    <div className={`test-result ${ok ? 'ok' : 'fail'}`}>
      {ok ? <CheckCircle2 size="1em" /> : <XCircle size="1em" />}
      <span>
        {label}：{text}
      </span>
    </div>
  )
}

export default function NetworkSettings(): React.JSX.Element {
  const proxy = useApp((s) => s.settings.proxy)
  const providers = useApp((s) => s.settings.providers)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ proxy: typeof proxy; report: NetworkReport } | null>(null)

  const test = async (): Promise<void> => {
    setTesting(true)
    setResult(null)
    try {
      const targets = Object.values(providers).map((p) => ({
        name: p.name,
        url: p.baseUrl.trim() || providerMeta(p.id).baseUrl
      }))
      setResult({ proxy, report: await window.api.testNetwork(proxy, targets) })
    } catch (e) {
      showToast(`测试失败：${(e as Error).message}`)
    } finally {
      setTesting(false)
    }
  }

  // 测试后又改了代理设置：旧结果不再适用
  const report = result?.proxy === proxy ? result.report : null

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
        <div className="field-hint">
          使用上面的代理设置，查询出口 IP 和地区（通过 cloudflare.com），并检查能否连接各厂商的 API 地址。不发送 API Key。
        </div>
        {report && (
          <>
            <Row
              label="出口"
              ok={report.exit.ok}
              text={report.exit.ok ? `${countryName(report.exit.country)}，${report.exit.ip}` : `查询失败，${report.exit.error}`}
            />
            {report.targets.map((t) => (
              <Row
                key={t.name}
                label={t.name}
                ok={t.ok}
                text={t.ok ? `可以连接，${t.ms} 毫秒，${t.proxy ? `经代理 ${t.proxy}` : '未经代理'}` : `无法连接，${t.error}`}
              />
            ))}
            <div className="field-hint">
              Gemini 只在部分国家和地区提供服务。代理按规则分流时，访问不同网站的出口可能不同。
            </div>
          </>
        )}
      </div>
    </div>
  )
}
