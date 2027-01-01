import { attach, bindingRadius, bindingTarget, followTargets } from './connectors'
import type { Editor } from './editor'
import {
  bounds,
  center,
  contains,
  copies,
  edit,
  pointBounds,
  rotate,
  shape,
  type Box,
  type DrawingElement,
  type Point,
} from './model'
import { pathThrough, svg } from './render'

const corners = ['nw', 'ne', 'se', 'sw']

// Work in canvas coordinates so editing a rotated arrow keeps its other points fixed.
function canvasPoints(el: DrawingElement): Point[] {
  const pivot = center(bounds([el]))
  return el.points!.map(([x, y]) => rotate([el.x + x, el.y + y], pivot, el.angle))
}

function middlePoint(points: Point[]): Point {
  if (points.length > 2) return points[Math.floor(points.length / 2)]
  const [[x, y], [u, v]] = points
  return [(x + u) / 2, (y + v) / 2]
}

export function drawSelection(layer: SVGGElement, selected: DrawingElement[], zoom: number) {
  const box = bounds(selected)
  const size = 9 / zoom,
    gap = 4 / zoom
  const x = box.x - gap,
    y = box.y - gap
  const w = box.width + gap * 2,
    h = box.height + gap * 2
  const border = { stroke: 'var(--selection)', 'stroke-width': 1.4 / zoom }
  const el = selected[0]
  if (
    selected.length === 1 &&
    el.points &&
    ((el.type === 'arrow' && el.points.length >= 2) ||
      (el.type === 'line' && el.points.length === 2 && !el.angle))
  ) {
    const points = canvasPoints(el)
    function dot([cx, cy]: Point, handle: string) {
      const middle = handle === 'middle'
      layer.append(
        svg('circle', {
          ...border,
          cx,
          cy,
          r: size * (el.type === 'arrow' ? 0.55 : 0.65),
          fill: middle ? border.stroke : 'white',
          opacity: middle ? 0.6 : 1,
          'data-handle': handle,
          cursor: 'move',
        }),
      )
    }
    if (el.type === 'arrow') dot(middlePoint(points), 'middle')
    dot(points[0], 'point0')
    dot(points[points.length - 1], 'point1')
    return
  }
  layer.append(svg('rect', { ...border, x, y, width: w, height: h, fill: 'none', 'pointer-events': 'none' }))
  for (const handle of corners) {
    const grip = svg('rect', {
      ...border,
      x: x + (handle.includes('e') ? w : 0) - size / 2,
      y: y + (handle.includes('s') ? h : 0) - size / 2,
      width: size,
      height: size,
      rx: 2 / zoom,
      fill: 'white',
      'data-handle': handle,
      cursor: handle + '-resize',
    })
    layer.append(grip)
  }
  layer.append(
    svg('circle', {
      ...border,
      cx: x + w / 2,
      cy: y - 22 / zoom,
      r: size * 0.6,
      fill: 'white',
      'data-handle': 'rotate',
      cursor: 'grab',
    }),
  )
}

function transform(box: Box, handle: string, from: Point, to: Point, constrain: boolean) {
  const dx = to[0] - from[0],
    dy = to[1] - from[1]
  if (handle.startsWith('point') || handle === 'middle') {
    return (el: DrawingElement) => {
      const path = canvasPoints(el)
      const bend = handle === 'middle' && path.length === 2
      if (bend) path.splice(1, 0, middlePoint(path))
      const index =
        handle === 'middle' ? Math.floor(path.length / 2) : handle === 'point0' ? 0 : path.length - 1
      path[index][0] += dx
      path[index][1] += dy
      const [x, y] = path[0]
      const points: Point[] = path.map(([px, py]) => [px - x, py - y])
      const { width, height } = pointBounds(points)
      return edit(el, {
        x,
        y,
        points,
        width,
        height,
        angle: 0,
        roundness: bend ? { type: 2 } : el.roundness,
      })
    }
  }
  if (handle === 'rotate') {
    const pivot = center(box)
    const angleAt = ([x, y]: Point) => Math.atan2(y - pivot[1], x - pivot[0])
    let angle = angleAt(to) - angleAt(from)
    if (constrain) angle = (Math.round((angle * 12) / Math.PI) * Math.PI) / 12
    return (el: DrawingElement) => {
      const [x, y] = center(bounds([el]))
      const [rx, ry] = rotate([x, y], pivot, angle)
      return edit(el, { x: el.x + rx - x, y: el.y + ry - y, angle: el.angle + angle })
    }
  }
  if (!handle) return (el: DrawingElement) => edit(el, { x: el.x + dx, y: el.y + dy })
  const west = handle.includes('w'),
    north = handle.includes('n')
  const x = box.x + (west ? box.width : 0),
    y = box.y + (north ? box.height : 0)
  let sx = box.width ? Math.max(0.01, 1 + (west ? -dx : dx) / box.width) : 1
  let sy = box.height ? Math.max(0.01, 1 + (north ? -dy : dy) / box.height) : 1
  if (constrain) sx = sy = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy
  return (el: DrawingElement) =>
    edit(el, {
      x: x + (el.x - x) * sx,
      y: y + (el.y - y) * sy,
      width: el.width * sx,
      height: el.height * sy,
      points: el.points?.map(([px, py]) => [px * sx, py * sy]),
      fontSize: el.fontSize && el.fontSize * sy,
    })
}

type Drag = (p: Point, event: PointerEvent, done: boolean) => void

function related(editor: Editor, hits: DrawingElement[]) {
  const groups = new Set(hits.flatMap((el) => el.groupIds))
  const ids = new Set(hits.map((el) => el.id))
  for (const el of editor.drawing.elements) {
    if (
      el.groupIds.some((id) => groups.has(id)) ||
      (el.frameId && ids.has(el.frameId)) ||
      (el.containerId && ids.has(el.containerId))
    )
      ids.add(el.id)
  }
  return ids
}

// Ellipses and diamonds bind along rays from the center. A uniform SVG stroke
// would extend too far from the edge on elongated shapes.
function radialBand(rx: number, ry: number, diamond: boolean, radius: number) {
  const outer: Point[] = []
  const inner: Point[] = []
  const samples = 128
  for (let i = 0; i < samples; i++) {
    const angle = (i * 2 * Math.PI) / samples
    const u = Math.cos(angle), v = Math.sin(angle)
    const scale = diamond ? Math.abs(u) + Math.abs(v) : 1
    const x = rx * u / scale, y = ry * v / scale
    const offset = radius / Math.hypot(x, y)
    const inset = Math.max(0, 1 - offset)
    outer.push([x * (1 + offset), y * (1 + offset)])
    inner.push([x * inset, y * inset])
  }
  function contour(points: Point[]) {
    if (!diamond) return `M${points.join('L')}Z`
    // Close along a side so all four tips have a smooth tangent.
    const side = samples / 8
    return pathThrough([...points.slice(side), ...points.slice(0, side + 1)], true) + 'Z'
  }
  return contour(outer) + contour(inner)
}

function showBindingArea(editor: Editor, point: Point) {
  const target = bindingTarget(editor.drawing.elements, point, editor.camera.zoom)
  if (!target) return
  const { width, height, angle, type, id } = target.el
  const [cx, cy] = center(target.el)
  const radius = bindingRadius / editor.camera.zoom
  const attrs = {
    'data-binding-target': id,
    transform: `translate(${cx} ${cy}) rotate(${(angle * 180) / Math.PI})`,
    opacity: 0.25,
    'pointer-events': 'none',
  }
  const rx = width / 2, ry = height / 2
  const area = type === 'ellipse' || type === 'diamond'
    ? svg('path', {
        ...attrs,
        d: radialBand(rx, ry, type === 'diamond', radius),
        fill: 'var(--selection)',
        'fill-rule': 'evenodd',
      })
    : svg('rect', {
        ...attrs,
        x: -rx,
        y: -ry,
        width,
        height,
        rx: Math.min(rx, ry, 1.6 * radius),
        fill: 'none', stroke: 'var(--selection)', 'stroke-width': 2 * radius,
      })
  editor.overlay.prepend(area)
}

function selectDrag(
  editor: Editor,
  start: Point,
  hit: DrawingElement | undefined,
  handle: string,
  e: PointerEvent,
): Drag | undefined {
  const { elements } = editor.drawing
  if (!hit && !handle) {
    const previous = e.shiftKey ? [...editor.selection] : []
    editor.select(previous)
    return (p, _, done) => {
      const box = pointBounds([start, p])
      const hits = elements.filter((el) => !el.locked && contains(box, bounds([el])))
      const ids = related(editor, hits)
      for (const id of previous) ids.add(id)
      if (done) return editor.select(ids)
      editor.highlight(elements.filter((el) => ids.has(el.id)))
      editor.overlay.append(
        svg('rect', {
          ...box,
          fill: 'var(--selection)',
          'fill-opacity': 0.13,
          stroke: 'var(--selection)',
          'vector-effect': 'non-scaling-stroke',
        }),
      )
    }
  }
  if (hit && !handle) {
    const group = related(editor, [hit])
    if (e.shiftKey) {
      const next = new Set(editor.selection)
      for (const id of group) {
        if (editor.selection.has(hit.id)) next.delete(id)
        else next.add(id)
      }
      editor.select(next)
      return
    }
    if (!editor.selection.has(hit.id)) editor.select(group)
  }
  const selected = editor.selected
  const box = bounds(selected)
  const keepRatio = selected.some((el) => el.type === 'text' || el.type === 'image' || el.angle)
  let source = elements
  let selection = editor.selection
  let moved = false
  let targets: Box[] | undefined
  return (p, event, done) => {
    if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) * editor.camera.zoom < 2) return
    moved = true
    if (!handle && source === elements && (e.altKey || event.altKey)) {
      const clones = copies(selected, 0, 0)
      source = [...elements, ...clones]
      selection = new Set(clones.map((el) => el.id))
      targets = undefined
    }
    // Bound connectors follow the selection, so their original positions are stale.
    targets ??= handle || (!editor.smartGuides && !editor.snap) ? [] : elements
      .filter((el) =>
        !selection.has(el.id) &&
        ![el.startBinding, el.endBinding].some((binding) => binding && selection.has(binding.elementId)),
      )
      .map((el) => bounds([el]))
    const moving = { ...box, x: box.x + p[0] - start[0], y: box.y + p[1] - start[1] }
    const guides = alignments(moving, targets, editor.camera.zoom)
    if (editor.snap) {
      for (const { axis, offset } of guides) {
        p[axis] += offset
        if (axis === 0) moving.x += offset
        else moving.y += offset
      }
    }
    const resize = transform(box, handle, start, p, event.shiftKey || keepRatio)
    const next = source.map((el) => (selection.has(el.id) ? resize(el) : el))
    if (!done) {
      editor.preview(followTargets(next, source), selection)
      if (editor.smartGuides) {
        for (const guide of guides) drawGuide(editor, moving, guide)
      }
      if (selected[0]?.type === 'arrow' && (handle === 'point0' || handle === 'point1')) {
        const arrow = next.find((el) => el.id === selected[0].id)!
        const points = canvasPoints(arrow)
        showBindingArea(editor, points[handle === 'point0' ? 0 : points.length - 1])
      }
      return
    }
    const attached = next.map((el) =>
      selection.has(el.id) ? attach(el, next, editor.camera.zoom, handle) : el,
    )
    editor.commit({ elements: attached }, selection)
  }
}

type Guide = { axis: 0 | 1; position: number; offset: number; from: number; to: number }

function alignments(moving: Box, targets: Box[], zoom: number) {
  const guides: Guide[] = []
  for (const axis of [0, 1] as const) {
    const origin = axis === 0 ? 'x' : 'y'
    const size = axis === 0 ? 'width' : 'height'
    const cross = axis === 0 ? 'y' : 'x'
    const span = axis === 0 ? 'height' : 'width'
    const anchors = (box: Box) => [box[origin], box[origin] + box[size] / 2, box[origin] + box[size]]
    const sources = anchors(moving)
    let best: Guide | undefined
    let distance = 7 / zoom
    for (const target of targets) {
      for (const position of anchors(target)) {
        const from = target[cross], to = from + target[span]
        if (best && position === best.position) {
          best.from = Math.min(best.from, from)
          best.to = Math.max(best.to, to)
          continue
        }
        for (const source of sources) {
          const offset = position - source
          if (Math.abs(offset) >= distance) continue
          distance = Math.abs(offset)
          best = { axis, position, offset, from, to }
        }
      }
    }
    if (best) guides.push(best)
  }
  return guides
}

function drawGuide(editor: Editor, moving: Box, guide: Guide) {
  const { axis, position, offset } = guide
  const vertical = axis === 0
  const start = vertical ? moving.y : moving.x
  const end = start + (vertical ? moving.height : moving.width)
  const padding = 8 / editor.camera.zoom
  const from = Math.min(start, guide.from) - padding
  const to = Math.max(end, guide.to) + padding
  editor.overlay.prepend(svg('line', {
    'data-guide': vertical ? 'vertical' : 'horizontal',
    x1: vertical ? position : from,
    y1: vertical ? from : position,
    x2: vertical ? position : to,
    y2: vertical ? to : position,
    stroke: '#e13787',
    'stroke-dasharray': editor.snap || Math.abs(offset) < 1e-6 ? 'none' : '4 3',
    'vector-effect': 'non-scaling-stroke',
    'pointer-events': 'none',
  }))
}

function snapped(editor: Editor, p: Point) {
  if (!editor.snap) return p
  const targets = editor.drawing.elements.filter((el) => !editor.selection.has(el.id)).map((el) => bounds([el]))
  const point = { x: p[0], y: p[1], width: 0, height: 0 }
  const result: Point = [...p]
  for (const { axis, position } of alignments(point, targets, editor.camera.zoom)) result[axis] = position
  return result
}

function hitAt(editor: Editor, e: MouseEvent) {
  const id = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]')?.getAttribute('data-id')
  return editor.drawing.elements.find((el) => el.id === id)
}

function startDrag(editor: Editor, e: PointerEvent, pan: boolean): Drag | undefined {
  const start = editor.world([e.clientX, e.clientY])
  const {
    tool,
    camera,
    drawing: { elements },
  } = editor
  if (pan || tool === 'hand' || editor.viewOnly) {
    return (_, event) =>
      editor.moveCamera({
        ...camera,
        x: camera.x - (event.clientX - e.clientX) / camera.zoom,
        y: camera.y - (event.clientY - e.clientY) / camera.zoom,
      })
  }
  const hit = hitAt(editor, e)
  if (tool === 'selection')
    return selectDrag(editor, start, hit, (e.target as SVGElement).dataset.handle ?? '', e)
  if (tool === 'text') {
    editor.editText(start, hit?.type === 'text' ? hit : undefined)
    return
  }
  if (tool === 'eraser') {
    const erased = new Set<string>()
    const erase: Drag = (_, event, done) => {
      const item = hitAt(editor, event)
      if (item) for (const id of related(editor, [item])) erased.add(id)
      const next = elements.filter((el) => !erased.has(el.id))
      if (done && erased.size) editor.commit({ elements: next })
      else editor.preview(next)
    }
    erase(start, e, false)
    return erase
  }
  if (tool === 'laser') {
    const points = [start]
    const path = svg('path', {
      stroke: '#fa4356',
      'stroke-width': 4 / camera.zoom,
      fill: 'none',
      'stroke-linecap': 'round',
    })
    editor.overlay.append(path)
    return (p, _, done) => {
      points.push(p)
      path.setAttribute('d', pathThrough(points, true))
      if (done) path.animate([{ opacity: 1 }, { opacity: 0 }], 450).onfinish = () => path.remove()
    }
  }
  const free = tool === 'freedraw'
  const linear = tool === 'line' || tool === 'arrow'
  const origin = free ? start : snapped(editor, start)
  if (tool === 'arrow') showBindingArea(editor, origin)
  const el = shape(tool, origin, editor.style)
  const points: Point[] = [[0, 0]]
  return (p, event, done) => {
    if (!free) p = snapped(editor, p)
    let dx = p[0] - origin[0],
      dy = p[1] - origin[1]
    if (event.shiftKey && !free) {
      if (linear) {
        const angle = (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) * Math.PI) / 4
        const length = Math.hypot(dx, dy)
        dx = Math.cos(angle) * length
        dy = Math.sin(angle) * length
      } else {
        const side = Math.max(Math.abs(dx), Math.abs(dy))
        dx = dx < 0 ? -side : side
        dy = dy < 0 ? -side : side
      }
    }
    let item: DrawingElement
    if (free || linear) {
      if (!free) points.length = 1
      const last = points[points.length - 1]
      if (dx !== last[0] || dy !== last[1]) points.push([dx, dy])
      const { width, height } = pointBounds(points)
      item = { ...el, points, width, height }
    } else item = { ...el, ...pointBounds([origin, [origin[0] + dx, origin[1] + dy]]) }
    if (!done) {
      editor.preview([...elements, item])
      if (tool === 'arrow') showBindingArea(editor, [origin[0] + dx, origin[1] + dy])
      return
    }
    const extent = linear ? Math.max(item.width, item.height) : Math.min(item.width, item.height)
    if (!free && extent * camera.zoom < 2) {
      editor.preview()
      return
    }
    if (!editor.locked && !free) editor.tool = 'selection'
    const ids = editor.tool === 'selection' ? [item.id] : []
    if (ids.length && tool === 'frame') {
      for (const child of elements) {
        if (child.type !== 'frame' && contains(item, bounds([child]))) ids.push(child.id)
      }
    }
    editor.commit({ elements: [...elements, attach(item, elements, camera.zoom)] }, ids)
  }
}

export function bindGestures(editor: Editor) {
  const { surface, signal } = editor
  let drag: Drag | undefined
  let space = false
  const pointers = new Map<number, Point>()
  let pinch: { anchor: Point; distance: number; zoom: number } | undefined
  function fingers() {
    const [a, b] = [...pointers.values()]
    return { mid: center(pointBounds([a, b])), distance: Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1])) }
  }
  function cancel() {
    drag = undefined
    pinch = undefined
    pointers.clear()
    editor.preview()
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.target as Element).closest('input,textarea,dialog')) return
      if (e.key === 'Escape') cancel()
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        space = true
        surface.classList.add('pan')
      }
    },
    { signal },
  )
  function releaseSpace() {
    space = false
    surface.classList.remove('pan')
  }
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.code === 'Space') releaseSpace()
    },
    { signal },
  )
  window.addEventListener(
    'blur',
    () => {
      releaseSpace()
      cancel()
    },
    { signal },
  )
  function clearHover() {
    editor.overlay.querySelector('[data-binding-target]')?.remove()
  }
  surface.onpointerleave = () => {
    if (!drag) clearHover()
  }
  surface.onpointerdown = (e) => {
    clearHover()
    if (e.button > 1) return
    e.preventDefault()
    editor.finishText()
    surface.focus({ preventScroll: true })
    surface.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.size === 1) drag = startDrag(editor, e, space || e.button === 1)
    if (pointers.size === 2) {
      drag = undefined
      editor.preview()
      const { mid, distance } = fingers()
      pinch = { anchor: editor.world(mid), distance, zoom: editor.camera.zoom }
    }
  }
  surface.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) {
      if (!pointers.size && editor.tool === 'arrow' && !editor.viewOnly) {
        clearHover()
        if (!space) showBindingArea(editor, snapped(editor, editor.world([e.clientX, e.clientY])))
      }
      return
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (pinch && pointers.size >= 2) {
      const { mid, distance } = fingers()
      const zoom = Math.min(30, Math.max(0.1, (pinch.zoom * distance) / pinch.distance))
      editor.moveCamera({
        zoom,
        x: pinch.anchor[0] - (mid[0] - innerWidth / 2) / zoom,
        y: pinch.anchor[1] - (mid[1] - innerHeight / 2) / zoom,
      })
    } else drag?.(editor.world([e.clientX, e.clientY]), e, false)
  }
  surface.onpointerup = (e) => {
    if (!pointers.delete(e.pointerId)) return
    drag?.(editor.world([e.clientX, e.clientY]), e, true)
    drag = undefined
    if (pointers.size < 2) pinch = undefined
  }
  surface.onpointercancel = cancel
  surface.ondblclick = (e) => {
    if (editor.viewOnly || editor.tool !== 'selection') return
    const hit = hitAt(editor, e)
    if (!hit || hit.type === 'text') editor.editText(editor.world([e.clientX, e.clientY]), hit)
  }
  surface.onwheel = (e) => {
    e.preventDefault()
    clearHover()
    const { x, y, zoom } = editor.camera
    if (e.ctrlKey || e.metaKey) editor.zoomTo(zoom * Math.exp(-e.deltaY * 0.01), [e.clientX, e.clientY])
    else
      editor.moveCamera({
        x: x + (e.shiftKey ? e.deltaY : e.deltaX) / zoom,
        y: y + (e.shiftKey ? 0 : e.deltaY) / zoom,
        zoom,
      })
  }
}
