import { useRef } from 'react'
import type { MacMenuAction } from '@shared/platform'
import { useUi, type MenuItem } from '../../store/uiStore'

const run = (action: MacMenuAction) => () => window.api.macMenu(action)

interface BarMenu {
  label: string
  items: MenuItem[]
}

const MENUS: BarMenu[] = [
  {
    label: 'Simple AI Studio',
    items: [
      { label: '关于 Simple AI Studio', onClick: run('about') },
      { separator: true },
      { label: '设置…', hint: '⌘,', onClick: () => useUi.getState().openSettings() },
      { separator: true },
      { label: '隐藏 Simple AI Studio', hint: '⌘H', onClick: run('hide') },
      { label: '隐藏其他', hint: '⌥⌘H', onClick: run('hideOthers') },
      { separator: true },
      { label: '退出 Simple AI Studio', hint: '⌘Q', onClick: run('quit') }
    ]
  },
  {
    label: '编辑',
    items: [
      { label: '撤销', hint: '⌘Z', onClick: run('undo') },
      { label: '重做', hint: '⇧⌘Z', onClick: run('redo') },
      { separator: true },
      { label: '剪切', hint: '⌘X', onClick: run('cut') },
      { label: '拷贝', hint: '⌘C', onClick: run('copy') },
      { label: '粘贴', hint: '⌘V', onClick: run('paste') },
      { label: '全选', hint: '⌘A', onClick: run('selectAll') }
    ]
  },
  {
    label: '窗口',
    items: [
      { label: '最小化', hint: '⌘M', onClick: run('minimize') },
      { label: '缩放', onClick: run('zoom') },
      { separator: true },
      { label: '进入或退出全屏幕', hint: '⌃⌘F', onClick: run('fullscreen') }
    ]
  }
]

/**
 * macOS：窗口顶部的一条，左端是系统的红黄绿按钮（由主进程定位到这里），其后是菜单。
 * 菜单与屏幕顶部菜单栏中的相同；按下时不抢走焦点，剪切、拷贝等作用于原来的输入框或选中的文字。
 */
export default function MacTitleBar(): React.JSX.Element {
  const menu = useUi((s) => s.menu)
  const openMenu = useUi((s) => s.openMenu)
  const closeMenu = useUi((s) => s.closeMenu)
  // 当前由这一条打开的菜单（菜单关闭后失效）
  const openedRef = useRef<{ label: string; items: MenuItem[] } | null>(null)
  const current = menu && openedRef.current?.items === menu.items ? openedRef.current.label : null
  // 按下时该菜单是否已打开：再点一次则收起
  const wasOpen = useRef(false)

  const show = (m: BarMenu, el: HTMLElement): void => {
    const r = el.getBoundingClientRect()
    openedRef.current = { label: m.label, items: m.items }
    openMenu(r.left, r.bottom + 2, m.items)
  }

  return (
    <div className="mac-bar">
      <div className="mac-lights" />
      {MENUS.map((m) => (
        <button
          key={m.label}
          className={`mac-menu${current === m.label ? ' open' : ''}${m === MENUS[0] ? ' app-name' : ''}`}
          onMouseDown={(e) => {
            e.preventDefault()
            wasOpen.current = current === m.label
          }}
          onClick={(e) => {
            if (wasOpen.current) closeMenu()
            else show(m, e.currentTarget)
          }}
          // 已打开某个菜单时，移到别的菜单上直接切换
          onMouseEnter={(e) => current && current !== m.label && show(m, e.currentTarget)}
        >
          {m.label}
        </button>
      ))}
    </div>
  )
}
