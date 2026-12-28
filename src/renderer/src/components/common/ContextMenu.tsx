import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useUi, type MenuItem } from '../../store/uiStore'

/** 取整到屏幕像素：否则悬停背景到菜单左右两边的距离可能相差一个像素 */
const snap = (px: number, round = Math.round): number => round(px * window.devicePixelRatio) / window.devicePixelRatio

/** 子菜单弹出位置：父菜单项的右侧，放不下时改到父菜单的左侧 */
interface Anchor {
  /** 父菜单项（根菜单为鼠标位置）的矩形 */
  left: number
  right: number
  top: number
}

/** 一级菜单；悬停在有子菜单的项上时，在其旁边弹出下一级 */
function MenuPanel({
  items,
  anchor,
  root,
  close
}: {
  items: MenuItem[]
  anchor: Anchor
  root: boolean
  close: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: anchor.right, y: anchor.top })
  const [open, setOpen] = useState<{ index: number; anchor: Anchor } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.width = ''
    // 减去极小的量，避免计算误差使恰好是整数的宽度多出一个像素
    const width = snap(el.getBoundingClientRect().width - 0.02, Math.ceil)
    el.style.width = `${width}px`
    const r = el.getBoundingClientRect()
    let x = anchor.right
    if (x + width > window.innerWidth - 4) x = root ? window.innerWidth - width - 4 : anchor.left - width
    // 子菜单的第一项与父菜单项对齐（减去菜单的边线和上内边距）
    const inset = (el.firstElementChild?.getBoundingClientRect().top ?? r.top) - r.top
    const y = root ? anchor.top : anchor.top - inset
    setPos({
      x: snap(Math.max(4, x)),
      y: snap(Math.max(4, Math.min(y, window.innerHeight - r.height - 4)))
    })
  }, [anchor, root, items])

  const openSub = (i: number, el: HTMLElement): void => {
    if (open?.index === i) return
    const r = el.getBoundingClientRect()
    const panel = ref.current?.getBoundingClientRect()
    setOpen({ index: i, anchor: { left: panel?.left ?? r.left, right: (panel?.right ?? r.right) - 2, top: r.top } })
  }

  return (
    <>
      <div ref={ref} className="ctx-menu" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
        {items.map((it, i) =>
          it.separator ? (
            <div key={i} className="ctx-sep" />
          ) : (
            <button
              key={i}
              className={`ctx-item${it.danger ? ' danger' : ''}${it.disabled ? ' disabled' : ''}${open?.index === i ? ' open' : ''}`}
              // 不用 disabled 属性：不能点的项也要能悬停展开其子菜单
              aria-disabled={it.disabled || undefined}
              onMouseEnter={(e) => (it.children?.length ? openSub(i, e.currentTarget) : setOpen(null))}
              onClick={(e) => {
                if (it.disabled || !it.onClick) {
                  if (it.children?.length) openSub(i, e.currentTarget)
                  return
                }
                close()
                it.onClick()
              }}
            >
              <span className="ctx-label">{it.label}</span>
              {it.children?.length ? <ChevronRight className="ctx-arrow" size="0.95em" /> : null}
            </button>
          )
        )}
      </div>
      {open && items[open.index]?.children && (
        <MenuPanel items={items[open.index].children!} anchor={open.anchor} root={false} close={close} />
      )}
    </>
  )
}

export default function ContextMenu(): React.JSX.Element | null {
  const menu = useUi((s) => s.menu)
  const close = useUi((s) => s.closeMenu)
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      // 各级菜单都在同一个容器中
      if (layerRef.current && !layerRef.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [menu, close])

  if (!menu) return null
  return (
    <div ref={layerRef} className="ctx-layer">
      <MenuPanel
        // 每次打开菜单重新开始（收起上次展开的子菜单）
        key={`${menu.x},${menu.y},${menu.items.length}`}
        items={menu.items}
        anchor={{ left: menu.x, right: menu.x, top: menu.y }}
        root
        close={close}
      />
    </div>
  )
}
