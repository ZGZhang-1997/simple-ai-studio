import { useState } from 'react'
import { CheckCircle2, Eye, EyeOff, LoaderCircle, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { providerMeta } from '@shared/providers'
import type { ProviderConfig, ProxyMode } from '@shared/types'
import { enabledModels, updateSettings, useApp } from '../../store/appStore'
import { showToast, useUi } from '../../store/uiStore'
import ParamsPanel from '../Chat/ParamsPanel'
import ModelOptions, { modelKey, parseModelKey } from '../common/ModelOptions'

export default function ProviderSettings(): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const selected = useUi((s) => s.settingsProvider) ?? settings.newSession.providerId
  const pid = settings.providers[selected] ? selected : Object.keys(settings.providers)[0]
  const { newSession } = settings

  return (
    <div className="form">
      <div className="seg provider-seg" role="tablist" aria-label="模型厂商">
        {Object.values(settings.providers).map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={p.id === pid}
            className={p.id === pid ? 'active' : ''}
            onClick={() => useUi.setState({ settingsProvider: p.id })}
          >
            {p.name}
          </button>
        ))}
      </div>

      <ProviderForm key={pid} pid={pid} />

      <div className="section-title">所有厂商通用</div>

      <div className="card">
        <div className="card-title">新会话默认模型</div>
        <select
          className="select"
          value={modelKey(newSession.providerId, newSession.model)}
          onChange={(e) => {
            const m = parseModelKey(e.target.value)
            updateSettings((s) => ({ ...s, newSession: { ...s.newSession, ...m } }))
          }}
        >
          <ModelOptions settings={settings} providerId={newSession.providerId} model={newSession.model} />
        </select>
        <div className="field-hint">只列出已填写 API Key 的厂商的模型。</div>
      </div>

      <div className="card">
        <div className="card-title">网络代理</div>
        <div className="radio-row">
          {(
            [
              ['system', '使用系统代理'],
              ['direct', '不使用代理'],
              ['custom', '自定义代理']
            ] as [ProxyMode, string][]
          ).map(([v, label]) => (
            <label key={v} className="radio">
              <input
                type="radio"
                checked={settings.proxy.mode === v}
                onChange={() => updateSettings((s) => ({ ...s, proxy: { ...s.proxy, mode: v } }))}
              />
              {label}
            </label>
          ))}
        </div>
        {settings.proxy.mode === 'custom' && (
          <div className="field">
            <input
              className="input"
              placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890"
              value={settings.proxy.url}
              onChange={(e) => updateSettings((s) => ({ ...s, proxy: { ...s.proxy, url: e.target.value } }))}
              spellCheck={false}
            />
          </div>
        )}
      </div>
    </div>
  )
}

/** 单个厂商的配置 */
function ProviderForm({ pid }: { pid: string }): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const provider = settings.providers[pid]
  const meta = providerMeta(pid)
  const [showKey, setShowKey] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [newModel, setNewModel] = useState('')
  const [filter, setFilter] = useState('')

  const update = (patch: Partial<ProviderConfig>): void =>
    updateSettings((s) => ({ ...s, providers: { ...s.providers, [pid]: { ...s.providers[pid], ...patch } } }))

  const enabled = enabledModels(settings, pid)
  const [testModel, setTestModel] = useState(
    settings.newSession.providerId === pid ? settings.newSession.model : (enabled[0]?.id ?? meta.models[0].id)
  )

  const fetchModels = async (): Promise<void> => {
    setFetching(true)
    try {
      const remote = await window.api.listModels(provider)
      const existing = new Map(provider.models.map((m) => [m.id, m]))
      const merged = remote.map((r) => ({ id: r.id, name: r.name, enabled: existing.get(r.id)?.enabled ?? false }))
      // 保留手动添加的模型
      for (const m of provider.models) if (!remote.some((r) => r.id === m.id) && m.custom) merged.push(m)
      update({ models: merged })
      showToast(`已获取 ${remote.length} 个模型，请勾选需要使用的模型`)
    } catch (e) {
      showToast(`获取失败：${(e as Error).message}`)
    } finally {
      setFetching(false)
    }
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const reply = await window.api.testProvider(provider, testModel)
      setTestResult({ ok: true, text: `连接成功：${reply.slice(0, 80)}` })
    } catch (e) {
      setTestResult({ ok: false, text: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }

  const addModel = (): void => {
    const id = newModel.trim().replace(/^models\//, '')
    if (!id) return
    if (provider.models.some((m) => m.id === id)) {
      showToast('该模型已存在')
      return
    }
    update({ models: [...provider.models, { id, name: id, enabled: true, custom: true }] })
    setNewModel('')
  }

  const shownModels = provider.models.filter(
    (m) => !filter || m.id.toLowerCase().includes(filter.toLowerCase()) || m.name.toLowerCase().includes(filter.toLowerCase())
  )

  return (
    <>
      <div className="card">
        <div className="card-title">{provider.name}</div>
        <div className="field">
          <label>API Key</label>
          <div className="input-group">
            <input
              className="input"
              type={showKey ? 'text' : 'password'}
              placeholder={meta.keyPlaceholder}
              value={provider.apiKey}
              onChange={(e) => update({ apiKey: e.target.value })}
              spellCheck={false}
            />
            <button className="icon-btn" onClick={() => setShowKey((v) => !v)} title={showKey ? '隐藏' : '显示'}>
              {showKey ? <EyeOff size="1.05em" /> : <Eye size="1.05em" />}
            </button>
          </div>
          <div className="field-hint">
            API Key 使用系统加密保存在本机。获取地址：
            <a href="#" onClick={(e) => { e.preventDefault(); void window.api.openExternal(meta.keyUrl) }}>
              {meta.keyUrl.replace('https://', '')}
            </a>
          </div>
        </div>
        <div className="field">
          <label>API 地址</label>
          <div className="input-group">
            <input
              className="input"
              placeholder={meta.baseUrl}
              value={provider.baseUrl}
              onChange={(e) => update({ baseUrl: e.target.value })}
              spellCheck={false}
            />
            <button className="btn" onClick={() => update({ baseUrl: meta.baseUrl })}>
              重置
            </button>
          </div>
          <div className="field-hint">使用中转/反向代理服务时修改此地址，请求路径为 {meta.pathHint}</div>
        </div>
        <div className="field">
          <label>测试连接</label>
          <div className="input-group">
            <select className="select" value={testModel} onChange={(e) => setTestModel(e.target.value)}>
              {(enabled.some((m) => m.id === testModel) ? enabled : [{ id: testModel, name: testModel }, ...enabled]).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <button className="btn" onClick={test} disabled={testing}>
              {testing ? <LoaderCircle className="spin" size="1em" /> : null} 测试
            </button>
          </div>
          {testResult && (
            <div className={`test-result ${testResult.ok ? 'ok' : 'fail'}`}>
              {testResult.ok ? <CheckCircle2 size="1em" /> : <XCircle size="1em" />}
              <span>{testResult.text}</span>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <div className="card-title">模型列表</div>
          <button className="btn" onClick={fetchModels} disabled={fetching || !provider.apiKey.trim()}>
            {fetching ? <LoaderCircle className="spin" size="1em" /> : <RefreshCw size="1em" />} 获取模型列表
          </button>
        </div>
        <div className="field-hint">勾选的模型会出现在聊天输入框的模型下拉框中。</div>
        {provider.models.length > 8 && (
          <input className="input" placeholder="筛选模型…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        )}
        <div className="model-list">
          {shownModels.map((m) => (
            <label key={m.id} className="model-item">
              <input
                type="checkbox"
                checked={m.enabled}
                onChange={(e) =>
                  update({ models: provider.models.map((x) => (x.id === m.id ? { ...x, enabled: e.target.checked } : x)) })
                }
              />
              <span className="model-name">{m.name}</span>
              <span className="model-id">{m.id}</span>
              <button
                className="icon-btn"
                title="移除"
                onClick={(e) => {
                  e.preventDefault()
                  update({ models: provider.models.filter((x) => x.id !== m.id) })
                }}
              >
                <Trash2 size="0.95em" />
              </button>
            </label>
          ))}
          {shownModels.length === 0 && <div className="empty-hint">暂无模型</div>}
        </div>
        <div className="input-group">
          <input
            className="input"
            placeholder={`手动添加模型 ID，如 ${meta.models[1].id}`}
            value={newModel}
            onChange={(e) => setNewModel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addModel()}
          />
          <button className="btn" onClick={addModel}>
            <Plus size="1em" /> 添加
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-title">默认调用参数</div>
        <div className="field-hint">
          新会话使用 {provider.name} 的模型时采用。留空表示不传该参数，使用模型自身的默认值。每个会话可在输入框下方的「参数」中单独调整。
        </div>
        <ParamsPanel
          providerId={pid}
          params={provider.params}
          onChange={(patch) => update({ params: { ...provider.params, ...patch } })}
        />
      </div>
    </>
  )
}
