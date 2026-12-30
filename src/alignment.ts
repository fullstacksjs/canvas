import { bounds, edit, type DrawingElement } from './model'
import type { Editor } from './editor'

export type Alignment = {
  axis: 'x' | 'y'
  anchor: 0 | 0.5 | 1 | 'spacing'
}

export function alignmentItems(selected: DrawingElement[]) {
  const byId = new Map(selected.map((el) => [el.id, el]))
  const items = new Map<string, DrawingElement[]>()
  for (const el of selected) {
    // Let the editor update bound endpoints when their targets move.
    if (
      el.type === 'arrow' &&
      !el.groupIds.length &&
      [el.startBinding, el.endBinding].some((binding) => binding && byId.has(binding.elementId))
    )
      continue

    const container = (el.containerId && byId.get(el.containerId)) || el
    const owner = (container.frameId && byId.get(container.frameId)) || container
    const key = owner.groupIds.at(-1) ?? owner.id
    const members = items.get(key)
    if (members) members.push(el)
    else items.set(key, [el])
  }
  return [...items.values()]
}

export function align(editor: Editor, items: DrawingElement[][], { axis, anchor }: Alignment) {
  if (items.length < (anchor === 'spacing' ? 3 : 2)) return
  const size = axis === 'x' ? 'width' : 'height'
  const boxes = items.map((members) => ({ members, ...bounds(members) }))
  const selection = bounds(items.flat())
  const offsets = new Map<string, number>()
  let cursor = selection[axis]
  let gap = 0
  if (anchor === 'spacing') {
    boxes.sort((a, b) => a[axis] - b[axis])
    gap = (selection[size] - boxes.reduce((sum, box) => sum + box[size], 0)) / (boxes.length - 1)
  }
  for (const box of boxes) {
    const target = anchor === 'spacing' ? cursor : selection[axis] + (selection[size] - box[size]) * anchor
    const delta = target - box[axis]
    if (Math.abs(delta) > 1e-8) {
      for (const member of box.members) offsets.set(member.id, delta)
    }
    cursor += box[size] + gap
  }
  if (!offsets.size) return
  editor.updateSelection((el) => {
    const delta = offsets.get(el.id)
    return delta === undefined ? el : edit(el, { [axis]: el[axis] + delta })
  })
}
