/**
 * 把按白底设计的图表改成「黑底白字」。不是整体反转明暗：
 *  - 黑、白、灰和接近白色的浅色底：白底改成深灰，黑字黑线改成白色，中间的灰色按深浅对应调整
 *  - 彩色的色块保持原样，画在彩色块上的文字和线条也保持原色
 *  - 直接画在底上的彩色文字和线条，若在深灰底上看不清则适当调亮
 */

/** 「黑底」的颜色（深灰），与 theme.css 中深色主题的 --bg-diagram 一致 */
export const DARK_BG = '#232428'

// ---------- 颜色（OKLab） ----------
interface Color {
  L: number
  a: number
  b: number
  alpha: number
}

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** 各分量 0–255，透明度 0–1 */
function fromRgb(r: number, g: number, b: number, alpha: number): Color {
  const [R, G, B] = [r, g, b].map((v) => toLinear(v / 255))
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    alpha
  }
}

function toLinearRgb({ L, a, b }: Color): number[] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v))

function toCss(c: Color): string {
  const rgb = toLinearRgb(c).map((v) => Math.round(clamp(toGamma(clamp(v))) * 255))
  if (c.alpha < 1) return `rgba(${rgb.join(', ')}, ${+c.alpha.toFixed(3)})`
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

const luminance = (c: Color): number => {
  const [r, g, b] = toLinearRgb(c).map(clamp)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(x: Color, y: Color): number {
  const a = luminance(x)
  const b = luminance(y)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const hex = (s: string): Color =>
  fromRgb(parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 1)
const BG = hex(DARK_BG)
/** 直接画在底上的彩色文字、线条与底色的对比度至少为 */
const TEXT_CONTRAST = 4.5
const LINE_CONTRAST = 4
/** 箭头、数据点的最大尺寸，像素 */
const MARK_SIZE = 24
const WHITE = hex('#ffffff')

let pixel: CanvasRenderingContext2D | null = null

/** 计算后的颜色值；不是颜色（none、渐变等）时返回 null */
function parseColor(css: string): Color | null {
  const m = /^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?\)$/.exec(css)
  if (m) return fromRgb(+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4])
  if (!/^(color|lab|lch|oklab|oklch)\(/.test(css)) return null
  // 其他写法的颜色：画到画布上取值
  pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', {
    willReadFrequently: true
  })!
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = css
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data
  return fromRgb(r, g, b, a / 255)
}

/** 黑、白、灰，以及略带颜色的深灰和近白色 */
function isNeutral({ L, a, b }: Color): boolean {
  const chroma = Math.hypot(a, b)
  return chroma < (L < 0.4 ? 0.06 : L < 0.9 ? 0.035 : 0.05)
}

/** 两种彩色的色相是否相近 */
function sameHue(x: Color, y: Color): boolean {
  const dot = x.a * y.a + x.b * y.b
  return dot > 0.95 * Math.hypot(x.a, x.b) * Math.hypot(y.a, y.b)
}

/** 黑白灰在深灰底上的对应颜色：白 → 底色，黑 → 白，略带的颜色保留（浅色底带颜色的比底色稍亮，以便区分） */
function mapNeutral(c: Color): Color {
  if (c.L < 0.45) return { ...c, L: 0.97 - (c.L / 0.45) * 0.06 }
  const t = (c.L - 0.45) / 0.55
  const tint = c.L >= 0.9 ? Math.hypot(c.a, c.b) * 2 : 0
  return { L: 0.91 - t * (0.91 - BG.L) + tint, a: c.a + BG.a * t, b: c.b + BG.b * t, alpha: c.alpha }
}

/** 调亮到与底色有足够的对比度（色相不变） */
function lighten(c: Color, on: Color, ratio: number): Color {
  if (contrast(c, on) >= ratio) return c
  let out = c
  for (let L = c.L + 0.02; L <= 0.98; L += 0.02) {
    // 太亮时降低饱和度，保持在可显示的范围内
    let k = 1
    out = { ...c, L }
    while (k > 0 && toLinearRgb(out).some((v) => v > 1.001 || v < -0.001)) {
      k -= 0.05
      out = { ...c, L, a: c.a * k, b: c.b * k }
    }
    if (contrast(out, on) >= ratio) break
  }
  return contrast(out, on) > contrast(c, on) ? out : c
}

const over = (top: Color, below: Color, alpha: number): Color => ({
  L: top.L * alpha + below.L * (1 - alpha),
  a: top.a * alpha + below.a * (1 - alpha),
  b: top.b * alpha + below.b * (1 - alpha),
  alpha: 1
})

// ---------- 图中的元素 ----------
interface Paint {
  el: Element
  prop: string
  color: Color
}

/** 改动：某个元素的某项样式改成新的值 */
interface Change {
  el: Element
  prop: string
  value: string
}

interface Item {
  el: Element
  type: 'shape' | 'line' | 'text'
  /** 填充（文字的颜色）；渐变、图案、图片为 'other' */
  fill: Color | 'other' | null
  /** 填充的不透明度（含各级 opacity） */
  opacity: number
  /** 需要改颜色的填充和描边 */
  fills: Paint[]
  strokes: Paint[]
  /** 所在范围（屏幕坐标） */
  box: [number, number, number, number] | null
  /** 图形的大小；一条路径中有多个图形时为平均每个的大小 */
  size: number
  /** 用来判断下面是什么的取样点 */
  points: [number, number][]
  /** 点是否在填充范围内 */
  hit: (x: number, y: number) => boolean
  /** 下面的色块（null 为画布）；跨在彩色块和底之间时 mixed 为 true */
  under: Item | null
  mixed: boolean
  /** 深色块上有浅色的字或线：保持原样 */
  keep: boolean
  /** 箭头、数据点：与线条同样处理，不当作其他内容的底 */
  mark: boolean
  /** 保持原色，画在它上面的内容也保持原色 */
  island: boolean
  /** 改后的底色 */
  color: Color
}

const isLight = (c: Color): boolean => c.L >= 0.7

/** 不显示或不应改动的元素 */
const SKIP = new Set([
  'clipPath',
  'mask',
  'filter',
  'linearGradient',
  'radialGradient',
  'style',
  'title',
  'desc',
  'metadata'
])
/** 定义后由别处引用的内容 */
const DEFS = new Set(['defs', 'symbol', 'marker', 'pattern'])
const SVG_NS = 'http://www.w3.org/2000/svg'
const TEXT_PARTS = 'tspan, textPath, a'

/** 去掉脚本、动画和外部资源（这份副本只用来量位置和取颜色） */
function sanitize(root: Element): void {
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (/^(script|iframe|object|embed|link|meta|base|audio|video|animate\w*|set)$/i.test(el.localName)) {
      el.remove()
      continue
    }
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name)) el.removeAttribute(name)
      else if (/^(xlink:)?href$|^src(set)?$/i.test(name) && !/^\s*(#|data:)/i.test(value)) el.removeAttribute(name)
      else if (/url\(\s*['"]?(?!['"]?(#|data:))/i.test(value)) el.removeAttribute(name)
    }
    if (el.localName === 'style') {
      el.textContent = (el.textContent ?? '')
        .replace(/@import[^;]*;?/gi, '')
        .replace(/@font-face\s*\{[^}]*\}/gi, '')
        .replace(/url\(\s*['"]?(?!['"]?(#|data:))[^)]*\)/gi, 'none')
        .replace(/:root\b/g, ':host > svg')
    }
  }
}

function boxOf(corners: DOMPoint[]): [number, number, number, number] {
  const xs = corners.map((p) => p.x)
  const ys = corners.map((p) => p.y)
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

const inBox = (b: Item['box'], x: number, y: number): boolean => !!b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]
const center = (b: Item['box']): [number, number][] => (b ? [[(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]] : [])

function recolor(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) return svg

  const copy = root.cloneNode(true) as SVGSVGElement
  const originals = [root, ...root.querySelectorAll('*')]
  const origin = new Map([copy as Element, ...copy.querySelectorAll('*')].map((el, i) => [el, originals[i]]))
  sanitize(copy)

  // 放进页面才能取得计算后的样式和位置；在同一步内移除，不会显示出来
  const host = document.createElement('div')
  host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; visibility: hidden; color-scheme: light'
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.append(copy)
  copy.style.visibility = 'visible'
  document.body.append(host)
  try {
    const changes = collect(copy, origin)
    if (!changes) return svg
    for (const c of changes) {
      const el = origin.get(c.el) as SVGElement | undefined
      el?.style?.setProperty(c.prop, c.value, 'important')
    }
  } finally {
    host.remove()
  }
  return new XMLSerializer().serializeToString(root)
}

/** 算出各处的新颜色；本来就是按深色底设计的图返回 null（不改） */
function collect(root: SVGSVGElement, origin: Map<Element, Element>): Change[] | null {
  const result: Change[] = []
  const put = ({ el, prop }: Paint, color: Color): void => {
    result.push({ el, prop, value: toCss(color) })
  }
  const items: Item[] = []
  /** 有动画改变颜色的元素不改 */
  const animated = (el: Element, prop: string): boolean =>
    !!origin.get(el)?.querySelector(`:scope > :is(animate, set, animateColor)[attributeName="${prop}"]`)

  const add = (item: Partial<Item> & Pick<Item, 'el' | 'type'>): Item => {
    const full: Item = {
      fill: null,
      opacity: 1,
      fills: [],
      strokes: [],
      box: null,
      size: Infinity,
      points: center(item.box ?? null),
      hit: () => true,
      under: null,
      mixed: false,
      keep: false,
      mark: false,
      island: false,
      color: BG,
      ...item
    }
    items.push(full)
    return full
  }

  const paintOf = (el: Element, cs: CSSStyleDeclaration, prop: 'fill' | 'stroke'): Color | 'other' | null => {
    const css = cs[prop]
    if (!css || css === 'none' || (prop === 'stroke' && parseFloat(cs.strokeWidth) === 0)) return null
    const color = parseColor(css)
    if (!color) return css.startsWith('url(') ? 'other' : null
    return color.alpha === 0 || animated(el, prop) ? null : color
  }

  /** 位置：范围和中心点（屏幕坐标） */
  const place = (el: SVGGraphicsElement): Pick<Item, 'box' | 'points'> & { ctm: DOMMatrix | null } => {
    const ctm = el.getScreenCTM()
    if (!ctm) return { box: null, points: [], ctm }
    const b = el.getBBox()
    const at = (x: number, y: number): DOMPoint => new DOMPoint(x, y).matrixTransform(ctm)
    const box = boxOf([
      at(b.x, b.y),
      at(b.x + b.width, b.y),
      at(b.x, b.y + b.height),
      at(b.x + b.width, b.y + b.height)
    ])
    return { box, points: center(box), ctm }
  }

  /** 定义在 defs、symbol、marker 中的内容：按画在底上处理 */
  const walkDefs = (el: Element, parent: CSSStyleDeclaration, inMarker: boolean): void => {
    if (SKIP.has(el.localName)) return
    const cs = getComputedStyle(el)
    const leaf = inMarker && el instanceof SVGGeometryElement
    for (const prop of ['fill', 'stroke'] as const) {
      // 没有自己的颜色时沿用引用它的元素的颜色
      if (!leaf && cs[prop] === parent[prop]) continue
      const c = paintOf(el, cs, prop)
      if (c && c !== 'other') {
        put({ el, prop, color: c }, isNeutral(c) ? mapNeutral(c) : inMarker ? lighten(c, BG, LINE_CONTRAST) : c)
      }
    }
    const marker = inMarker || el.localName === 'marker' || el.localName === 'pattern'
    for (const child of el.children) walkDefs(child, cs, marker)
  }

  /** foreignObject 中的网页内容 */
  const walkHtml = (el: Element, opacity: number): void => {
    const cs = getComputedStyle(el)
    if (cs.display === 'none') return
    const r = el.getBoundingClientRect()
    const box: Item['box'] = [r.left, r.top, r.right, r.bottom]
    const alpha = opacity * parseFloat(cs.opacity)
    const bg = parseColor(cs.backgroundColor)
    const strokes: Paint[] = []
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      const c = parseColor(cs[`border${side}Color`])
      if (c && parseFloat(cs[`border${side}Width`]) > 0) {
        strokes.push({ el, prop: `border-${side.toLowerCase()}-color`, color: c })
      }
    }
    const filled = !!bg && bg.alpha > 0
    if (filled || strokes.length) {
      add({
        el,
        type: filled ? 'shape' : 'line',
        box,
        fill: filled ? bg : null,
        opacity: alpha * (bg?.alpha ?? 0),
        fills: filled ? [{ el, prop: 'background-color', color: bg }] : [],
        strokes
      })
    }
    const color = parseColor(cs.color)
    if (color && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) {
      add({ el, type: 'text', box, fill: color, fills: [{ el, prop: 'color', color }] })
    }
    for (const child of el.children) walkHtml(child, alpha)
  }

  const walk = (el: Element, parentOpacity: number, parent: CSSStyleDeclaration): void => {
    const tag = el.localName
    if (SKIP.has(tag)) return
    if (DEFS.has(tag)) return walkDefs(el, parent, false)
    if (el.namespaceURI !== SVG_NS) return
    const cs = getComputedStyle(el)
    if (cs.display === 'none') return
    const opacity = parentOpacity * parseFloat(cs.opacity)
    if (opacity === 0) return
    // 浅灰的阴影在深灰底上像发光，改成黑色的
    if (cs.filter.includes('drop-shadow(')) {
      const value = cs.filter.replace(/rgba?\([^)]*\)/g, 'rgba(0, 0, 0, 0.5)')
      result.push({ el, prop: 'filter', value })
    }
    if (tag === 'foreignObject') {
      for (const child of el.children) walkHtml(child, opacity)
      return
    }
    const visible = cs.visibility === 'visible'

    if (tag === 'text') {
      if (!visible) return
      const { box, points } = place(el as SVGGraphicsElement)
      const fills: Paint[] = []
      const strokes: Paint[] = []
      for (const part of [el, ...el.querySelectorAll(TEXT_PARTS)]) {
        const s = part === el ? cs : getComputedStyle(part)
        const fill = paintOf(part, s, 'fill')
        const stroke = paintOf(part, s, 'stroke')
        if (fill && fill !== 'other') fills.push({ el: part, prop: 'fill', color: fill })
        if (stroke && stroke !== 'other') strokes.push({ el: part, prop: 'stroke', color: stroke })
      }
      if (fills.length || strokes.length) {
        // 判断明暗时看文字本身所在的部分，不看只作为容器的 text
        const main = fills.find((p) =>
          [...p.el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim())
        )
        add({ el, type: 'text', box, points, fill: (main ?? fills[0])?.color ?? null, fills, strokes })
      }
      return
    }

    const isShape = el instanceof SVGGeometryElement
    if (isShape || tag === 'use' || tag === 'image') {
      if (!visible) return
      const fill = tag === 'image' ? 'other' : tag === 'line' ? null : paintOf(el, cs, 'fill')
      const stroke = tag === 'image' ? null : paintOf(el, cs, 'stroke')
      if (!fill && !stroke) return
      const { box, points, ctm } = place(el as SVGGraphicsElement)
      const alpha = opacity * parseFloat(cs.fillOpacity) * (fill && fill !== 'other' ? fill.alpha : 1)
      const item = add({
        el,
        // 引用的多为文字的字形，按文字处理
        type: tag === 'use' ? 'text' : fill ? 'shape' : 'line',
        box,
        points,
        fill,
        opacity: alpha,
        fills: fill && fill !== 'other' ? [{ el, prop: 'fill', color: fill }] : [],
        strokes: stroke && stroke !== 'other' ? [{ el, prop: 'stroke', color: stroke }] : []
      })
      if (!isShape) item.hit = (x, y) => inBox(box, x, y)
      else if (ctm) {
        let inverse: DOMMatrix | null = null
        item.hit = (x, y) => el.isPointInFill(new DOMPoint(x, y).matrixTransform((inverse ??= ctm.inverse())))
        if (item.type === 'shape' && box) {
          item.size = Math.max(box[2] - box[0], box[3] - box[1])
          const pieces = el.getAttribute('d')?.match(/m/gi)?.length ?? 1
          if (pieces > 1 && item.size >= MARK_SIZE) {
            const scale = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c))
            item.size = (el.getTotalLength() * scale) / pieces / 4
          }
        }
        if (item.type === 'line') {
          // 线条：沿线取几个点
          const length = el.getTotalLength()
          if (length > 0) {
            item.points = [0.08, 0.29, 0.5, 0.71, 0.92].map((t) => {
              const p = el.getPointAtLength(length * t).matrixTransform(ctm)
              return [p.x, p.y]
            })
          }
        }
      }
      return
    }

    for (const child of el.children) walk(child, opacity, cs)
  }

  const rootStyle = getComputedStyle(root)
  const rootBox = root.getBoundingClientRect()
  const area = Math.max(1, rootBox.width * rootBox.height)
  const rootBg = parseColor(rootStyle.backgroundColor)
  if (rootBg && rootBg.alpha > 0) {
    add({
      el: root,
      type: 'shape',
      box: [-Infinity, -Infinity, Infinity, Infinity],
      points: [],
      fill: rootBg,
      opacity: rootBg.alpha,
      fills: [{ el: root, prop: 'background-color', color: rootBg }]
    })
  }
  for (const child of root.children) walk(child, 1, rootStyle)

  // 箭头、数据点：与某条线颜色相近、上面没有文字的小图形
  const lines = items.filter((i) => i.type === 'line')
  const hues = lines.flatMap((i) => i.strokes.map((s) => s.color)).filter((c) => !isNeutral(c))
  const labels = items.flatMap((i) => (i.type === 'text' ? i.points : []))
  for (const item of items) {
    const { fill, box } = item
    if (item.size >= MARK_SIZE || !fill || fill === 'other' || isNeutral(fill)) continue
    item.mark = hues.some((c) => sameHue(c, fill)) && !labels.some(([x, y]) => inBox(box, x, y) && item.hit(x, y))
  }

  // 各元素下面是什么：最上面的一个不太透明的色块
  const covers: Item[] = []
  for (const item of items) {
    const found = item.points.map(([x, y]) => {
      for (let i = covers.length - 1; i >= 0; i--)
        if (inBox(covers[i].box, x, y) && covers[i].hit(x, y)) return covers[i]
      return null
    })
    if (found.length) {
      const count = (u: Item | null): number => found.filter((f) => f === u).length
      item.under = found.reduce((best, u) => (count(u) > count(best) ? u : best))
      item.mixed = found.some((u) => u !== item.under)
    }
    if (item.type === 'shape' && item.fill && item.opacity >= 0.5 && !item.mark) covers.push(item)
  }

  // 深色块上有浅色的字或线：整块保持原样
  for (const item of items) {
    const u = item.under
    const c = item.type === 'line' ? item.strokes[0]?.color : item.fill
    if (!u || u.fill === 'other' || !u.fill || !c || c === 'other' || !isLight(c)) continue
    if (isNeutral(u.fill) && (item.type === 'text' ? c.L - u.fill.L >= 0.08 : u.fill.L < 0.5)) u.keep = true
  }

  // 直接画在底上的都是浅色、没有深色：本来就是为深色底设计的
  let light = 0
  let dark = 0
  for (const item of items) {
    if (item.under || item.keep) continue
    const c = item.type === 'line' ? item.strokes[0]?.color : item.fill
    if (!c || c === 'other') continue
    if (item.type === 'shape' ? isNeutral(c) && c.L < 0.55 : c.L < 0.55) dark++
    else if (item.type !== 'shape' && isLight(c)) light++
  }
  if (light && !dark) return null

  const canvas = { island: false, color: BG }

  for (const item of items) {
    const under = item.under ?? canvas
    const { fill, opacity } = item
    if (under.island) {
      // 彩色块上的内容保持原色；线条有一部分在底上时用两边都看得清的灰色
      item.island = true
      item.color = fill && fill !== 'other' ? over(fill, under.color, opacity) : under.color
      if (item.mixed && item.type === 'line') {
        for (const s of item.strokes) if (s.color.L < 0.55) put(s, lighten(s.color, BG, 3.5))
      }
      continue
    }
    if (item.type === 'text') {
      for (const p of item.fills) {
        const mapped = isNeutral(p.color) ? mapNeutral(p.color) : lighten(p.color, under.color, TEXT_CONTRAST)
        const now = contrast(mapped, under.color)
        const better = now >= TEXT_CONTRAST || now >= contrast(p.color, under.color)
        if (better || p.color.L >= 0.7) put(p, mapped)
      }
      for (const p of item.strokes) if (isNeutral(p.color)) put(p, mapNeutral(p.color))
      continue
    }

    if (fill === 'other') {
      item.island = opacity >= 0.5
      item.color = WHITE
    } else if (fill) {
      let color: Color
      if (item.keep) {
        const whole = item.box ? (item.box[2] - item.box[0]) * (item.box[3] - item.box[1]) >= area / 2 : false
        color = whole ? fill : lighten(fill, under.color, 1.35)
        item.island = true
      } else if (isNeutral(fill)) color = mapNeutral(fill)
      else {
        color = lighten(fill, under.color, item.mark ? LINE_CONTRAST : 1.5)
        item.island = opacity >= 0.5 && !item.mark
      }
      item.color = over(color, under.color, opacity)
      for (const p of item.fills) put(p, color)
    }
    for (const s of item.strokes) {
      const neutral = isNeutral(s.color)
      // 保持原样的色块，边框也保持；其中深色块的彩色边框与线条同样处理
      if (item.island && (neutral || !item.keep)) continue
      const mapped = neutral ? mapNeutral(s.color) : lighten(s.color, under.color, LINE_CONTRAST)
      put(s, item.mixed && neutral && s.color.L < 0.55 ? { ...mapped, L: 0.64 } : mapped)
    }
  }
  return result
}

const cache = new Map<string, string>()

/** 图表的「黑底」版本（不含底色）；相同的图只处理一次 */
export function darkSvg(svg: string): string {
  let out = cache.get(svg)
  if (out === undefined) {
    try {
      out = recolor(svg)
    } catch (e) {
      console.error('图表配色失败', e)
      out = svg
    }
    cache.set(svg, out)
    if (cache.size > 100) cache.delete(cache.keys().next().value!)
  }
  return out
}

/** 给 SVG 加上底色（保存「黑底」的图时用） */
export function withBackground(svg: string, color: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) return svg
  const vb = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
  const rect = doc.createElementNS(SVG_NS, 'rect')
  const box = vb?.length === 4 ? vb : ['0', '0', '100%', '100%']
  ;['x', 'y', 'width', 'height'].forEach((name, i) => rect.setAttribute(name, box[i]))
  rect.setAttribute('style', `fill: ${color}; stroke: none`)
  root.prepend(rect)
  return new XMLSerializer().serializeToString(root)
}
