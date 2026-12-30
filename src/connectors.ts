import { pointBounds, center, edit, rotate, type Drawing, type DrawingElement, type Point } from './model'

function localPoint(el: DrawingElement, p: Point): Point {
  const [x, y] = rotate(p, center(el), -el.angle)
  return [x - el.x, y - el.y]
}

export const bindingRadius = 10

export function bindingTarget(elements: Drawing['elements'], point: Point, zoom: number) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]
    if (!['ellipse', 'rectangle', 'diamond', 'image', 'text'].includes(el.type) || !el.width || !el.height)
      continue
    const [x, y] = localPoint(el, point)
    const dx = Math.abs(x - el.width / 2),
      dy = Math.abs(y - el.height / 2)
    const rx = el.width / 2,
      ry = el.height / 2
    let distance = Math.max(dx - rx, dy - ry)
    if (el.type === 'ellipse' || el.type === 'diamond') {
      const ratio = el.type === 'ellipse' ? Math.hypot(dx / rx, dy / ry) : dx / rx + dy / ry
      if (!ratio) continue
      distance = Math.hypot(dx, dy) * (1 - 1 / ratio)
    }
    if (Math.abs(distance) <= bindingRadius / zoom) return { el, distance }
  }
  return null
}

function bindingAt(elements: Drawing['elements'], point: Point, zoom: number) {
  const target = bindingTarget(elements, point, zoom)
  return target && { elementId: target.el.id, focus: 0, gap: Math.max(1, target.distance) }
}

// Moving the bend keeps both bindings. Moving an endpoint only updates that end.
export function attach(arrow: DrawingElement, elements: Drawing['elements'], zoom: number, handle = '') {
  if (arrow.type !== 'arrow' || !arrow.points?.length || arrow.angle || handle === 'middle') return arrow
  const [dx, dy] = arrow.points[arrow.points.length - 1]
  return {
    ...arrow,
    startBinding:
      handle === 'point1' ? arrow.startBinding : bindingAt(elements, [arrow.x, arrow.y], zoom),
    endBinding:
      handle === 'point0' ? arrow.endBinding : bindingAt(elements, [arrow.x + dx, arrow.y + dy], zoom),
  }
}

export function followTargets(elements: Drawing['elements'], previous: Drawing['elements']) {
  if (!elements.some((el) => el.startBinding || el.endBinding)) return elements
  const before = new Map(previous.map((el) => [el.id, el]))
  const after = new Map(elements.map((el) => [el.id, el]))
  function follow(point: Point, id?: string) {
    const old = id && before.get(id),
      next = id && after.get(id)
    if (!old || !next || old === next || !old.width || !old.height) return point
    const [x, y] = localPoint(old, point)
    return rotate(
      [next.x + (x * next.width) / old.width, next.y + (y * next.height) / old.height],
      center(next),
      next.angle,
    )
  }
  return elements.map((el) => {
    if (el.type !== 'arrow' || !el.points?.length || el.angle || before.get(el.id) !== el) return el
    const end = el.points[el.points.length - 1]
    const first: Point = [el.x, el.y],
      last: Point = [el.x + end[0], el.y + end[1]]
    const start = follow(first, el.startBinding?.elementId)
    const finish = follow(last, el.endBinding?.elementId)
    if (first === start && last === finish) return el
    const points: Point[] = el.points.map(([x, y], i) => {
      if (!i) return [0, 0]
      if (i === el.points!.length - 1) return [finish[0] - start[0], finish[1] - start[1]]
      return [el.x + x - start[0], el.y + y - start[1]]
    })
    const { width, height } = pointBounds(points)
    return edit(el, { x: start[0], y: start[1], width, height, points })
  })
}

// Editable files store both the arrow's endpoints and the reverse references.
export function syncBindings(elements: Drawing['elements']) {
  const ids = new Set(elements.map((el) => el.id))
  const arrows = new Map<string, Set<string>>()
  for (const el of elements) {
    for (const binding of [el.startBinding, el.endBinding]) {
      if (!binding) continue
      const { elementId } = binding
      if (!arrows.has(elementId)) arrows.set(elementId, new Set())
      arrows.get(elementId)!.add(el.id)
    }
  }
  return elements.map((el) => {
    const incoming = arrows.get(el.id)
    const boundElements =
      el.boundElements?.filter((b) => (b.type === 'arrow' ? incoming?.has(b.id) : ids.has(b.id))) ?? []
    const existing = new Set(boundElements.map((b) => b.id))
    for (const id of incoming ?? []) {
      if (!existing.has(id)) boundElements.push({ type: 'arrow', id })
    }
    const startBinding = el.startBinding && !ids.has(el.startBinding.elementId) ? null : el.startBinding
    const endBinding = el.endBinding && !ids.has(el.endBinding.elementId) ? null : el.endBinding
    if (
      startBinding === el.startBinding &&
      endBinding === el.endBinding &&
      boundElements.length === (el.boundElements?.length ?? 0) &&
      boundElements.every((b, i) => el.boundElements?.[i] === b)
    )
      return el
    return edit(el, { boundElements, startBinding, endBinding })
  })
}
