import {
  bounds,
  center,
  localBox,
  type Drawing,
  type DrawingContent,
  type DrawingElement,
  type Point,
} from './model'

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  return node
}

export function fontFamily(el: DrawingElement) {
  switch (el.fontFamily) {
    case 2:
      return 'Arial, sans-serif'
    case 3:
      return 'monospace'
    case 6:
      return 'Inter, sans-serif'
    default:
      return 'Excalifont, sans-serif'
  }
}

const ctx = document.createElement('canvas').getContext('2d')!

export function measureText(el: DrawingElement, text: string) {
  const size = el.fontSize ?? 22
  ctx.font = size + 'px ' + fontFamily(el)
  const lines = text.split('\n')
  const width = lines.reduce((w, line) => Math.max(w, ctx.measureText(line).width), 1)
  return { text, originalText: text, width, height: lines.length * size * (el.lineHeight ?? 1.25) }
}

function label(el: DrawingElement) {
  const size = el.fontSize ?? 22
  const height = size * (el.lineHeight ?? 1.25)
  const align = el.textAlign === 'center' ? 0.5 : el.textAlign === 'right' ? 1 : 0
  const text = svg('text', {
    'font-family': fontFamily(el),
    'font-size': size,
    fill: el.strokeColor,
    'text-anchor': align === 0.5 ? 'middle' : align ? 'end' : 'start',
    'xml:space': 'preserve',
  })
  for (const [i, line] of (el.text ?? '').split('\n').entries()) {
    const span = svg('tspan', { x: el.width * align, y: (i + 0.5) * height + size * 0.34 })
    span.textContent = line
    text.append(span)
  }
  return text
}

// Interpolate the original points, including the endpoints of connectors.
export function pathThrough(points: Point[], smooth: boolean) {
  if (!points.length) return ''
  let d = 'M' + points[0]
  if (points.length === 1) return d + 'l0.01 0'
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    if (!smooth || points.length === 2) {
      d += 'L' + b
      continue
    }
    const before = points[i - 2] ?? a,
      after = points[i + 1] ?? b
    d +=
      'C' +
      [
        a[0] + (b[0] - before[0]) / 6,
        a[1] + (b[1] - before[1]) / 6,
        b[0] - (after[0] - a[0]) / 6,
        b[1] - (after[1] - a[1]) / 6,
        ...b,
      ]
  }
  return d
}

// Bow the long edges slightly. A stable seed keeps the ink still while panning.
function outline(el: DrawingElement) {
  const { width: w, height: h } = el
  if (el.points) return pathThrough(el.points, !!el.roundness || el.type === 'freedraw')
  if (el.type === 'ellipse') {
    const arc = `a${w / 2} ${h / 2} 0 1 1`
    return `M0 ${h / 2} ${arc} ${w} 0 ${arc} ${-w} 0Z`
  }
  let seed = el.seed
  function edge(x: number, y: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const amount = (seed / 0x100000000 - 0.5) * el.roughness * 0.05
    return 'q' + [x / 2 - y * amount, y / 2 + x * amount, x, y]
  }
  if (el.type === 'diamond') {
    const x = w / 2,
      y = h / 2
    return `M${x} 0${edge(x, y)}${edge(-x, y)}${edge(-x, -y)}${edge(x, -y)}Z`
  }
  const r = el.roundness ? Math.min(w / 4, h / 4, el.roundness.value ?? 24) : 0
  const dx = w - 2 * r,
    dy = h - 2 * r
  return `M${r} 0${edge(dx, 0)}q${r} 0 ${r} ${r}
    ${edge(0, dy)}q0 ${r} ${-r} ${r}
    ${edge(-dx, 0)}q${-r} 0 ${-r} ${-r}
    ${edge(0, -dy)}q0 ${-r} ${r} ${-r}Z`
}

function arrowhead([x, y]: Point, [px, py]: Point, width: number) {
  const a = Math.atan2(py - y, px - x)
  const length = Math.min(16 + width, Math.hypot(px - x, py - y) * 0.45)
  const wing = (angle: number) => [x + length * Math.cos(angle), y + length * Math.sin(angle)]
  return 'M' + wing(a - 0.46) + 'L' + [x, y] + 'L' + wing(a + 0.46)
}

let patternId = 0

export function shapeFill(parent: SVGElement, color: string, style: string, spacing = 8) {
  if (color === 'transparent' || (style !== 'hachure' && style !== 'cross-hatch')) return color

  const id = 'fill-' + ++patternId
  const pattern = svg('pattern', {
    id,
    patternUnits: 'userSpaceOnUse',
    width: spacing,
    height: spacing,
    patternTransform: 'rotate(41)',
  })
  const mid = spacing / 2
  const d = `M${mid} 0V${spacing}` + (style === 'cross-hatch' ? `M0 ${mid}H${spacing}` : '')
  pattern.append(svg('path', { d, stroke: color, 'stroke-width': 1 }))
  parent.append(pattern)
  return `url(#${id})`
}

export function renderElement(el: DrawingElement, files: Drawing['files'], interactive = false) {
  const [cx, cy] = center(localBox(el))
  const node = svg('g', {
    transform: `translate(${el.x} ${el.y}) rotate(${(el.angle * 180) / Math.PI} ${cx} ${cy})`,
    opacity: el.opacity / 100,
  })
  if (interactive && !el.locked) node.dataset.id = el.id
  if (el.type === 'text') {
    node.append(label(el))
  } else if (el.type === 'image') {
    const src = el.fileId && files[el.fileId]?.dataURL
    if (src && /^data:image\//i.test(src)) {
      const [sx, sy] = el.scale ?? [1, 1]
      node.append(
        svg('image', {
          href: src,
          width: el.width,
          height: el.height,
          preserveAspectRatio: 'none',
          transform: `translate(${sx < 0 ? el.width : 0} ${sy < 0 ? el.height : 0}) scale(${sx} ${sy})`,
        }),
      )
    }
  } else {
    const d = outline(el)
    const ink = svg('g', {
      stroke: el.strokeColor,
      'stroke-width': el.strokeWidth,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      fill: 'none',
    })
    const path = svg('path', {
      d,
      fill:
        el.type === 'freedraw' || el.type === 'arrow' || el.type === 'frame'
          ? 'none'
          : shapeFill(node, el.backgroundColor, el.fillStyle),
    })
    if (el.strokeStyle === 'dashed' || el.type === 'frame') path.setAttribute('stroke-dasharray', '9 7')
    if (el.strokeStyle === 'dotted') path.setAttribute('stroke-dasharray', '1 6')
    ink.append(path)
    const p = el.points
    if (p && p.length >= 2) {
      if (el.startArrowhead) ink.append(svg('path', { d: arrowhead(p[0], p[1], el.strokeWidth) }))
      if (el.endArrowhead)
        ink.append(svg('path', { d: arrowhead(p[p.length - 1], p[p.length - 2], el.strokeWidth) }))
    }
    node.append(ink)
    if (interactive)
      node.append(
        svg('path', {
          d,
          fill: 'none',
          stroke: 'transparent',
          'stroke-width': 12,
          'vector-effect': 'non-scaling-stroke',
        }),
      )
  }
  if (interactive && (el.type === 'text' || el.type === 'image')) {
    node.append(svg('rect', { width: el.width, height: el.height, fill: 'transparent' }))
  }
  return node
}

export function picture(drawing: DrawingContent, padding: number, background?: string) {
  const { x, y, width, height } = bounds(drawing.elements)
  const rect = {
    x: x - padding,
    y: y - padding,
    width: Math.ceil(width + padding * 2),
    height: Math.ceil(height + padding * 2),
  }
  const root = svg('svg', {
    viewBox: [rect.x, rect.y, rect.width, rect.height].join(' '),
    width: rect.width,
    height: rect.height,
  })
  if (background) root.append(svg('rect', { ...rect, fill: background }))
  for (const el of drawing.elements) root.append(renderElement(el, drawing.files ?? {}))
  return root
}
