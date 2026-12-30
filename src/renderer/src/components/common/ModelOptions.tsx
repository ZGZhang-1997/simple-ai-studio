import { providerReady, sortedProviders } from '@shared/providers'
import type { ModelInfo, Settings } from '@shared/types'
import { enabledModels } from '../../store/appStore'
import { useOAuth } from '../../store/oauthStore'

/** 下拉框选项的值：厂商 ID + 模型 ID（模型 ID 中可能含 “/”，以第一个为界） */
export const modelKey = (providerId: string, model: string): string => `${providerId}/${model}`

export function parseModelKey(key: string): { providerId: string; model: string } {
  const i = key.indexOf('/')
  return { providerId: key.slice(0, i), model: key.slice(i + 1) }
}

/** 按厂商分组的模型选项：可以使用的厂商，以及当前选中模型所属的厂商 */
export default function ModelOptions({
  settings,
  providerId,
  model
}: {
  settings: Settings
  providerId: string
  model: string
}): React.JSX.Element {
  const logins = useOAuth((s) => s.logins)
  const groups = sortedProviders(settings.providers)
    .filter((p) => p.id === providerId || providerReady(p, logins))
    .map((p) => {
      const models: Pick<ModelInfo, 'id' | 'name' | 'note'>[] = enabledModels(settings, p.id)
      const missing = p.id === providerId && !models.some((m) => m.id === model)
      return { id: p.id, name: p.name, models: missing ? [{ id: model, name: model }, ...models] : models }
    })
  if (providerId && !settings.providers[providerId]) {
    groups.unshift({ id: providerId, name: '已删除的厂商', models: [{ id: model, name: model }] })
  }

  return (
    <>
      {groups
        .filter((g) => g.models.length > 0)
        .map((g) => (
          <optgroup key={g.id} label={g.name}>
            {g.models.map((m) => (
              <option key={m.id} value={modelKey(g.id, m.id)} data-note={m.note}>
                {m.name}
              </option>
            ))}
          </optgroup>
        ))}
    </>
  )
}
