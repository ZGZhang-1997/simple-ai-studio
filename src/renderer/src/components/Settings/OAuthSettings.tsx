import { useState } from 'react'
import { CheckCircle2, CircleAlert, CircleDashed, LoaderCircle, XCircle } from 'lucide-react'
import { OAUTH_PROVIDERS, providerReady } from '@shared/providers'
import { useApp } from '../../store/appStore'
import { cancelLogin, login, logout, useOAuth } from '../../store/oauthStore'
import ModelList from './ModelList'
import ProviderPicker from './ProviderPicker'

/** 不用 API Key、登录账号使用的厂商 */
export default function OAuthSettings(): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const logins = useOAuth((s) => s.logins)
  const all = Object.values(OAUTH_PROVIDERS)
  const [selected, setSelected] = useState(all[0].id)
  const meta = OAUTH_PROVIDERS[selected]
  const provider = settings.providers[selected]
  const fetched = useOAuth((s) => s.fetched[selected])

  return (
    <div className="form">
      <ProviderPicker
        label="登录方式"
        providers={all.map((m) => ({ ...settings.providers[m.id], name: m.label }))}
        value={selected}
        onSelect={setSelected}
      />
      <LoginCard key={selected} id={selected} />
      <ModelList
        key={`models-${selected}`}
        provider={provider}
        ready={providerReady(provider, logins)}
        example={meta.example}
        fetched={fetched}
      />
    </div>
  )
}

const STATES = {
  none: { icon: CircleDashed, text: '尚未登录' },
  expired: { icon: CircleAlert, text: '登录已失效' },
  ok: { icon: CheckCircle2, text: '已登录' }
}

function LoginCard({ id }: { id: string }): React.JSX.Element {
  const { state, account, plan } = useOAuth((s) => s.logins[id]) ?? { state: 'none' }
  const busy = useOAuth((s) => s.busy[id])
  const error = useOAuth((s) => s.errors[id])
  const { icon: Icon, text } = STATES[state]

  return (
    <div className="card">
      <div className="card-title">登录</div>
      <div className={`login-state ${state}`}>
        <Icon size="1.1em" />
        <span>{text}</span>
        {account && <span className="login-account">{state === 'ok' ? account : `上次登录的账号：${account}`}</span>}
      </div>
      <div className="row-actions">
        {busy === 'login' ? (
          <>
            <span className="login-waiting">
              <LoaderCircle className="spin" size="1em" /> 请在浏览器中完成登录
            </span>
            <button className="btn" onClick={() => void cancelLogin(id)}>
              取消
            </button>
          </>
        ) : state === 'ok' ? (
          <>
            {!plan && (
              <button className="btn btn-chatgpt" disabled={!!busy} onClick={() => void login(id, 'consent')}>
                重新授权
              </button>
            )}
            <button className="btn" disabled={!!busy} onClick={() => void logout(id)}>
              {busy === 'logout' && <LoaderCircle className="spin" size="1em" />} 退出登录
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-chatgpt" onClick={() => void login(id, 'saved')}>
              使用 ChatGPT 登录
            </button>
            {account && (
              <button className="btn" onClick={() => void login(id, 'other')}>
                使用其他账号登录
              </button>
            )}
          </>
        )}
      </div>
      {error && (
        <div className="test-result fail">
          <XCircle size="1em" />
          <span>{error}</span>
        </div>
      )}
      {state !== 'ok' ? (
        <div className="field-hint">
          登录后使用 ChatGPT 套餐的用量，不需要 API Key。登录在浏览器中进行，本软件不会得到密码和 ChatGPT 中的对话。
        </div>
      ) : plan ? (
        <div className="field-hint">
          使用 ChatGPT 套餐的用量，不需要 API Key。
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault()
              void window.api.openExternal(OAUTH_PROVIDERS[id].usageUrl)
            }}
          >
            管理用量
          </a>
        </div>
      ) : (
        <div className="field-hint error">
          登录时没有允许使用 ChatGPT 套餐，不能使用模型。请重新授权，或在 API配置 中使用 API Key。
        </div>
      )}
    </div>
  )
}
