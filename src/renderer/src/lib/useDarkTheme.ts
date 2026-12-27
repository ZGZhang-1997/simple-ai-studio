import { useSyncExternalStore } from 'react'
import { useApp } from '../store/appStore'

const mq = window.matchMedia('(prefers-color-scheme: dark)')
const subscribe = (cb: () => void): (() => void) => {
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

/** 当前是否为深色主题（「跟随系统」时按系统） */
export function useDarkTheme(): boolean {
  const theme = useApp((s) => s.settings.appearance.theme)
  const system = useSyncExternalStore(subscribe, () => mq.matches)
  return theme === 'dark' || (theme === 'system' && system)
}
