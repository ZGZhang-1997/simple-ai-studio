import { useState } from 'react'
import { CheckCircle2, Eye, EyeOff, LoaderCircle, Pencil, Plus, RefreshCw, X, XCircle } from 'lucide-react'
import { defaultProvider, PROTOCOLS, providerReady, PROVIDERS, sortedProviders } from '@shared/providers'
import type { ProviderConfig } from '@shared/types'
import { deleteProvider, enabledModels, errText, newId, updateSettings, useApp } from '../../store/appStore'
import { confirmDialog, showToast, useUi } from '../../store/uiStore'
import CustomProviderDialog, { type CustomProvider } from './CustomProviderDialog'
import ModelPicker from './ModelPicker'
import ProviderPicker from './ProviderPicker'

export default function ProviderSettings(): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const selected = useUi((s) => s.settingsProvider) ?? settings.lastParams.providerId
  const providers = sortedProviders(settings.providers)
  const current = settings.providers[selected] ?? providers[0]
  /** 正在新建，或编辑当前的自定义厂商 */
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null)

  const select = (id: string): void => useUi.setState({ settingsProvider: id })

  const save = (value: CustomProvider): void => {
    setEditing(null)
    const config: ProviderConfig =
      editing === 'edit' ? current : { ...defaultProvider(`custom-${newId()}`), createdAt: Date.now() }
    updateSettings((s) => ({ ...s, providers: { ...s.providers, [config.id]: { ...config, ...value } } }))
    select(config.id)
  }

  const remove = async (p: ProviderConfig): Promise<void> => {
    const ok = await confirmDialog(
      `删除「${p.name}」？`,
      '它的 API Key、API 地址和模型列表将一并删除，无法恢复。用过它的会话仍会保留，继续对话前需要重新选择模型。',
      { okText: '删除', danger: true }
    )
    if (ok) deleteProvider(p.id)
  }

  return (
    <div className="form">
      <div className="provider-row">
        <ProviderPicker providers={providers} value={current.id} onSelect={select} onDelete={(p) => void remove(p)} />
        <button className="icon-btn" title="自定义api接入" onClick={() => setEditing('new')}>
          <Plus size="1.15em" />
        </button>
      </div>

      <ProviderForm key={current.id} pid={current.id} onEdit={() => setEditing('edit')} />

      {editing && (
        <CustomProviderDialog
          initial={editing === 'edit' ? { name: current.name, protocol: current.protocol ?? 'chat' } : undefined}
          taken={providers.filter((p) => editing === 'new' || p !== current).map((p) => p.name)}
          onClose={() => setEditing(null)}
          onSubmit={save}
        />
      )}
    </div>
  )
}

/** 完整的请求地址，填写自定义厂商的 API 地址时对照 */
function requestUrl(p: ProviderConfig): string {
  if (!p.protocol) return ''
  const { path, example } = PROTOCOLS[p.protocol]
  const base = (p.baseUrl.trim() || example).replace(/\/+$/, '')
  // 路径中已有版本号，地址中也写了的会去掉
  return (path.startsWith('/v1') ? base.replace(p.protocol === 'gemini' ? /\/v1beta$/ : /\/v1$/, '') : base) + path
}

/** 单个厂商的配置；onEdit：编辑自定义厂商的名称和协议格式 */
function ProviderForm({ pid, onEdit }: { pid: string; onEdit: () => void }): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const provider = settings.providers[pid]
  /** 自定义厂商没有 */
  const meta = PROVIDERS[pid]
  const [showKey, setShowKey] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [newModel, setNewModel] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)

  const update = (patch: Partial<ProviderConfig>): void =>
    updateSettings((s) => ({ ...s, providers: { ...s.providers, [pid]: { ...s.providers[pid], ...patch } } }))

  const enabled = enabledModels(settings, pid)
  const [chosenModel, setTestModel] = useState(enabled[0]?.id ?? meta?.models[0].id ?? '')
  const testModel = chosenModel || (enabled[0]?.id ?? '')
  const testModels =
    !testModel || enabled.some((m) => m.id === testModel) ? enabled : [{ id: testModel, name: testModel }, ...enabled]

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
      showToast(`获取失败：${errText(e)}`)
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
      setTestResult({ ok: false, text: errText(e) })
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
        {provider.protocol ? (
          <div className="card-title-row">
            <div className="card-title">
              {provider.name}
              <span className="provider-protocol">{PROTOCOLS[provider.protocol].name}</span>
            </div>
            <button className="btn" onClick={onEdit}>
              <Pencil size="0.9em" /> 编辑
            </button>
          </div>
        ) : (
          <div className="card-title">{provider.name}</div>
        )}
        <div className="field">
          <label>API Key</label>
          <div className="input-group">
            <input
              className="input"
              type={showKey ? 'text' : 'password'}
              placeholder={meta?.keyPlaceholder ?? '不需要 API Key 的服务可以不填'}
              value={provider.apiKey}
              onChange={(e) => update({ apiKey: e.target.value })}
              spellCheck={false}
            />
            <button className="icon-btn" onClick={() => setShowKey((v) => !v)} title={showKey ? '隐藏' : '显示'}>
              {showKey ? <EyeOff size="1.05em" /> : <Eye size="1.05em" />}
            </button>
          </div>
          <div className="field-hint">
            API Key 使用系统加密保存在本机。
            {meta && (
              <>
                获取地址：
                <a href="#" onClick={(e) => { e.preventDefault(); void window.api.openExternal(meta.keyUrl) }}>
                  {meta.keyUrl.replace('https://', '')}
                </a>
              </>
            )}
          </div>
        </div>
        <div className="field">
          <label>API 地址</label>
          <div className="input-group">
            <input
              className="input"
              placeholder={meta?.baseUrl ?? (provider.protocol && `如 ${PROTOCOLS[provider.protocol].example}`)}
              value={provider.baseUrl}
              onChange={(e) => update({ baseUrl: e.target.value })}
              spellCheck={false}
            />
            {meta && (
              <button className="btn" onClick={() => update({ baseUrl: meta.baseUrl })}>
                重置
              </button>
            )}
          </div>
          <div className="field-hint">
            {meta
              ? `使用中转/反向代理服务时修改此地址，请求路径为 ${meta.pathHint}`
              : `完整的请求地址${provider.baseUrl.trim() ? '' : '示例'}：${requestUrl(provider)}`}
          </div>
        </div>
        <div className="field">
          <label>测试连接</label>
          <div className="input-group">
            <select className="select" value={testModel} onChange={(e) => setTestModel(e.target.value)}>
              {!testModels.length && <option value="">请先在下方添加模型</option>}
              {testModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <button className="btn" onClick={test} disabled={testing || !testModel}>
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
        <div className="card-title">模型列表</div>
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
        <div className="model-picker-row">
          <ModelPicker
            models={provider.models}
            open={pickerOpen}
            setOpen={setPickerOpen}
            onChange={(models) => update({ models })}
          />
          <button className="btn" onClick={fetchModels} disabled={fetching || !providerReady(provider)}>
            {fetching ? <LoaderCircle className="spin" size="1em" /> : <RefreshCw size="1em" />} 更新厂商模型
          </button>
        </div>
        <div className="input-group">
          <input
            className="input"
            placeholder={meta ? `手动添加模型 ID，如 ${meta.models[1].id}` : '手动添加模型 ID'}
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
