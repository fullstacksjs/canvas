export type Point = [number, number]
export type Box = { x: number; y: number; width: number; height: number }
export type Camera = { x: number; y: number; zoom: number }
export const shapes = [
  'rectangle',
  'diamond',
  'ellipse',
  'arrow',
  'line',
  'freedraw',
  'text',
  'image',
  'frame',
] as const
export type Shape = (typeof shapes)[number]
export type Tool = Shape | 'hand' | 'selection' | 'eraser' | 'laser'
export type Style = {
  strokeColor: string
  backgroundColor: string
  strokeWidth: number
  roughness: number
  strokeStyle: string
  opacity: number
}

// Keep coordinates, relative path points and IDs in the editable file format.
// Edits copy the element so additional fields from existing boards survive.
export interface DrawingElement extends Box, Style {
  id: string
  type: Shape
  angle: number
  seed: number
  version: number
  versionNonce: number
  updated: number
  fillStyle: string
  link: string | null
  startBinding?: { elementId: string } | null
  endBinding?: { elementId: string } | null
  groupIds: string[]
  frameId?: string | null
  containerId?: string | null
  boundElements?: { id: string; type: string }[] | null
  roundness?: { type: number; value?: number } | null
  isDeleted?: boolean
  locked?: boolean
  points?: Point[]
  text?: string
  fontSize?: number
  fontFamily?: number
  lineHeight?: number
  textAlign?: string
  fileId?: string | null
  scale?: Point
  startArrowhead?: string | null
  endArrowhead?: string | null
}
export type BinaryFiles = Record<string, { id: string; dataURL: string; mimeType: string; created: number }>
export type DrawingContent = { elements: readonly DrawingElement[]; files?: BinaryFiles }
export type Drawing = DrawingContent & { files: BinaryFiles; background: string }
export type Scene = Drawing & { camera?: Camera }
export type LibraryItems = (DrawingContent & {
  id: string
  status: string
  created: number
})[]

export const uniqueId = () => crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
const random = () => Math.floor(Math.random() * 0x7fffffff)
export const defaults: Style = {
  strokeColor: '#22232a',
  backgroundColor: 'transparent',
  strokeWidth: 2,
  roughness: 1,
  strokeStyle: 'solid',
  opacity: 100,
}

export function shape(type: Shape, [x, y]: Point, style = defaults): DrawingElement {
  return {
    id: uniqueId(),
    type,
    x,
    y,
    width: 0,
    height: 0,
    ...style,
    angle: 0,
    seed: random(),
    groupIds: [],
    version: 1,
    versionNonce: random(),
    updated: Date.now(),
    fillStyle: 'solid',
    link: null,
    isDeleted: false,
    locked: false,
    boundElements: [],
    frameId: null,
    roundness: type === 'rectangle' ? { type: 3 } : null,
    ...(type === 'arrow' || type === 'line'
      ? {
          startBinding: null,
          endBinding: null,
          lastCommittedPoint: null,
          startArrowhead: null,
          endArrowhead: type === 'arrow' ? 'arrow' : null,
        }
      : {}),
    ...(type === 'freedraw' ? { pressures: [], simulatePressure: true, lastCommittedPoint: null } : {}),
  }
}

export function edit(el: DrawingElement, changes: Partial<DrawingElement>): DrawingElement {
  return { ...el, ...changes, version: el.version + 1, updated: Date.now(), versionNonce: random() }
}

export function filesFor(elements: readonly DrawingElement[], files: BinaryFiles) {
  const used: BinaryFiles = Object.create(null)
  for (const { fileId } of elements) {
    if (fileId && Object.hasOwn(files, fileId)) used[fileId] = files[fileId]
  }
  return used
}

export function copies(elements: readonly DrawingElement[], dx: number, dy: number) {
  const ids = new Map(elements.map((el) => [el.id, uniqueId()]))
  const groups = new Map<string, string>()
  function binding(value: DrawingElement['startBinding']) {
    const elementId = value && ids.get(value.elementId)
    return elementId ? { ...value, elementId } : null
  }
  return elements.map((el) => ({
    ...el,
    id: ids.get(el.id)!,
    index: null,
    x: el.x + dx,
    y: el.y + dy,
    frameId: (el.frameId && ids.get(el.frameId)) || null,
    containerId: (el.containerId && ids.get(el.containerId)) || null,
    ...(el.type === 'arrow' && {
      startBinding: binding(el.startBinding),
      endBinding: binding(el.endBinding),
    }),
    boundElements:
      el.boundElements?.filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id)! })) ?? [],
    groupIds: el.groupIds.map((group) => {
      if (!groups.has(group)) groups.set(group, uniqueId())
      return groups.get(group)!
    }),
  }))
}

export function pointBounds(points: readonly Point[]): Box {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const [x, y] of points) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function localBox(el: DrawingElement): Box {
  return el.points?.length ? pointBounds(el.points) : { x: 0, y: 0, width: el.width, height: el.height }
}

export function center(box: Box): Point {
  return [box.x + box.width / 2, box.y + box.height / 2]
}

export function rotate([x, y]: Point, [cx, cy]: Point, angle: number): Point {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]
}

export function bounds(elements: readonly DrawingElement[]): Box {
  if (!elements.length) return { x: 0, y: 0, width: 0, height: 0 }
  const corners: Point[] = []
  for (const el of elements) {
    const box = localBox(el)
    const x = el.x + box.x,
      y = el.y + box.y
    const right = x + box.width,
      bottom = y + box.height
    const pivot: Point = [(x + right) / 2, (y + bottom) / 2]
    corners.push(
      rotate([x, y], pivot, el.angle),
      rotate([right, y], pivot, el.angle),
      rotate([right, bottom], pivot, el.angle),
      rotate([x, bottom], pivot, el.angle),
    )
  }
  return pointBounds(corners)
}

export function fitCamera(
  elements: readonly DrawingElement[],
  width = window.innerWidth,
  height = window.innerHeight,
): Camera {
  const box = bounds(elements)
  const twoRows = width <= 1030 && height > 520
  const verticalSpace = height <= 520 ? 136 : twoRows ? 234 : 202
  const fit = Math.min(
    1,
    (width - (width < 600 ? 30 : 72)) / (box.width || 1),
    (height - verticalSpace) / (box.height || 1),
  )
  const zoom = elements.length ? Math.max(0.1, Math.floor(fit * 100) / 100) : 1
  const [x, y] = center(box)
  return { x, y: y - (twoRows ? 24 / zoom : 0), zoom }
}

export function contains(outer: Box, inner: Box) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

// Only reassess frame membership for moved elements or a changed frame.
// Preserve partial overlaps on imported boards until their geometry changes.
export function updateFrames(elements: Drawing['elements'], previous: Drawing['elements']) {
  const frames = elements.filter((el) => el.type === 'frame')
  const oldFrames = previous.filter((el) => el.type === 'frame')
  if (!frames.length && !oldFrames.length) return elements
  const old = new Map(previous.map((el) => [el.id, el]))
  function moved(el: DrawingElement) {
    const before = old.get(el.id)
    return (
      !before ||
      before.x !== el.x ||
      before.y !== el.y ||
      before.width !== el.width ||
      before.height !== el.height ||
      before.angle !== el.angle
    )
  }
  const changed = frames.length !== oldFrames.length || frames.some(moved)
  const boxes = frames.reverse().map((el) => ({ id: el.id, box: bounds([el]) }))
  return elements.map((el) => {
    if (el.type === 'frame' || (!changed && !moved(el))) return el
    const box = bounds([el])
    const frameId = boxes.find((frame) => contains(frame.box, box))?.id ?? null
    return frameId === (el.frameId ?? null) ? el : edit(el, { frameId })
  })
}
