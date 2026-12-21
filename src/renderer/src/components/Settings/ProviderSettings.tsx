import { useState } from 'react'
import { CheckCircle2, Eye, EyeOff, LoaderCircle, Plus, RefreshCw, X, XCircle } from 'lucide-react'
import { providerMeta } from '@shared/providers'
import type { ProviderConfig } from '@shared/types'
import { enabledModels, updateSettings, useApp } from '../../store/appStore'
import { showToast, useUi } from '../../store/uiStore'
import ModelPicker from './ModelPicker'

export default function ProviderSettings(): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const selected = useUi((s) => s.settingsProvider) ?? settings.lastParams.providerId
  const pid = settings.providers[selected] ? selected : Object.keys(settings.providers)[0]

  return (
    <div className="form">
      <div className="field">
        <label>模型厂商</label>
        <select
          className="select provider-select"
          value={pid}
          onChange={(e) => useUi.setState({ settingsProvider: e.target.value })}
        >
          {Object.values(settings.providers).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <ProviderForm key={pid} pid={pid} />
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
  const [pickerOpen, setPickerOpen] = useState(false)

  const update = (patch: Partial<ProviderConfig>): void =>
    updateSettings((s) => ({ ...s, providers: { ...s.providers, [pid]: { ...s.providers[pid], ...patch } } }))

  const enabled = enabledModels(settings, pid)
  const [testModel, setTestModel] = useState(enabled[0]?.id ?? meta.models[0].id)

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
      setPickerOpen(true)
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
            <div className={`test-result ${testResult.ok ? 'info' : 'fail'}`}>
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
            {fetching ? <LoaderCircle className="spin" size="1em" /> : <RefreshCw size="1em" />} 更新模型列表
          </button>
        </div>
        <div className="field-hint">
          在下拉菜单中勾选要使用的模型（可多选），或在下方手动添加。选好的模型列在这里，会出现在聊天输入框的模型下拉框中。
        </div>
        <div className="chosen-models">
          {enabled.length ? (
            provider.models
              .filter((m) => m.enabled)
              .map((m) => (
                <div key={m.id} className="model-item">
                  <span className="model-name">{m.name}</span>
                  <span className="model-id">{m.id}</span>
                  {m.custom && <span className="model-tag">手动添加</span>}
                  <button
                    className="icon-btn"
                    title={m.custom ? '删除这个手动添加的模型' : '不再使用'}
                    onClick={() =>
                      update({
                        models: m.custom
                          ? provider.models.filter((x) => x.id !== m.id)
                          : provider.models.map((x) => (x.id === m.id ? { ...x, enabled: false } : x))
                      })
                    }
                  >
                    <X size="0.95em" />
                  </button>
                </div>
              ))
          ) : (
            <div className="empty-hint">尚未选择模型</div>
          )}
        </div>
        <ModelPicker
          models={provider.models}
          open={pickerOpen}
          setOpen={setPickerOpen}
          onChange={(models) => update({ models })}
        />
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
    </>
  )
}
