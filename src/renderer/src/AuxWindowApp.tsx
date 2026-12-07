import { useEffect, useState } from 'react'
import type { AuxWindowData } from '@shared/types'
import { useApp } from './store/appStore'
import { useAppearance } from './App'
import AuxPane from './components/Chat/AuxPane'
import Dialog from './components/common/Dialog'
import ContextMenu from './components/common/ContextMenu'
import Toast from './components/common/Toast'
import TooltipLayer from './components/common/Tooltip'

/** 把主窗口推送的内容放进本窗口的 store，供 AuxPane 显示 */
function apply(d: AuxWindowData): void {
  useApp.setState({
    ready: true,
    settings: d.settings,
    tree: { folders: [], sessions: d.meta ? [d.meta] : [], trash: [] },
    sessions: d.session ? { [d.auxId]: d.session } : {},
    auxExpanded: { [d.mainId]: d.expanded },
    streams: d.busy ? { [d.auxId]: { requestId: '', sessionId: d.auxId, turnId: '' } } : {}
  })
}

/** 小窗：独立的系统窗口，只显示辅助窗口 */
export default function AuxWindowApp(): React.JSX.Element {
  const [data, setData] = useState<AuxWindowData | null>(null)
  useAppearance(false)

  useEffect(() => {
    document.body.classList.add('aux-window')
    let got = false
    const take = (d: AuxWindowData | null): void => {
      if (!d) return
      got = true
      apply(d)
      setData(d)
    }
    const off = window.api.onAuxWindowData(take)
    // 已收到推送时不再用先前取得的（可能较旧的）内容覆盖
    void window.api.auxWindowGetData().then((d) => !got && take(d))
    return off
  }, [])

  if (!data) return <div className="app-loading" />
  return (
    <>
      <AuxPane key={data.mainId + '|' + data.auxId} mainId={data.mainId} auxId={data.auxId} windowMode />
      <ContextMenu />
      <Dialog />
      <Toast />
      <TooltipLayer />
    </>
  )
}
