import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Plus, RefreshCw } from 'lucide-react'
import type { ModelInfo, ProviderConfig } from '@shared/types'
import { errText, refreshModels, updateProvider } from '../../store/appStore'
import { showToast } from '../../store/uiStore'
import ChosenModel from './ChosenModel'
import ModelPicker from './ModelPicker'

/** 厂商的模型列表：选好的模型、厂商提供的模型和手动添加 */
export default function ModelList({
  provider,
  ready,
  example,
  fetched = 0
}: {
  provider: ProviderConfig
  /** 已填写 API Key 或已登录，可以更新厂商模型 */
  ready: boolean
  /** 手动添加模型时的示例 */
  example?: string
  /** 在别处更新厂商模型的次数：增加时展开菜单 */
  fetched?: number
}): React.JSX.Element {
  const [fetching, setFetching] = useState(false)
  const [newModel, setNewModel] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const update = (models: ModelInfo[]): void => updateProvider(provider.id, { models })
  const updateModel = (id: string, patch: Partial<ModelInfo>): void =>
    update(provider.models.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  const enabled = provider.models.filter((m) => m.enabled)

  const seen = useRef(fetched)
  useEffect(() => {
    if (fetched !== seen.current) setPickerOpen(true)
    seen.current = fetched
  }, [fetched])

  const fetchModels = async (): Promise<void> => {
    setFetching(true)
    try {
      const n = await refreshModels(provider.id)
      showToast(`已获取 ${n} 个模型，请勾选需要使用的模型`)
      setPickerOpen(true)
    } catch (e) {
      showToast(`获取失败：${errText(e)}`)
    } finally {
      setFetching(false)
    }
  }

  const addModel = (): void => {
    const id = newModel.trim().replace(/^models\//, '')
    if (!id) return
    if (provider.models.some((m) => m.id === id)) {
      showToast('该模型已存在')
      return
    }
    update([...provider.models, { id, name: id, enabled: true, custom: true }])
    setNewModel('')
  }

  return (
    <div className="card">
      <div className="card-title">模型列表</div>
      <div className="field-hint">选好的模型将出现在输入框供选择。</div>
      <div className="chosen-models">
        {enabled.length ? (
          enabled.map((m) => (
            <ChosenModel
              key={m.id}
              model={m}
              onNote={(note) => updateModel(m.id, { note })}
              onRemove={() =>
                m.custom ? update(provider.models.filter((x) => x.id !== m.id)) : updateModel(m.id, { enabled: false })
              }
            />
          ))
        ) : (
          <div className="empty-hint">尚未选择模型</div>
        )}
      </div>
      <div className="model-picker-row">
        <ModelPicker models={provider.models} open={pickerOpen} setOpen={setPickerOpen} onChange={update} />
        <button className="btn" onClick={fetchModels} disabled={fetching || !ready}>
          {fetching ? <LoaderCircle className="spin" size="1em" /> : <RefreshCw size="1em" />} 更新厂商模型
        </button>
      </div>
      <div className="input-group">
        <input
          className="input"
          placeholder={example ? `手动添加模型 ID，如 ${example}` : '手动添加模型 ID'}
          value={newModel}
          onChange={(e) => setNewModel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addModel()}
        />
        <button className="btn" onClick={addModel}>
          <Plus size="1em" /> 添加
        </button>
      </div>
    </div>
  )
}
