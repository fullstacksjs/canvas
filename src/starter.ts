import type { DrawingElement, LibraryItems, Point } from './model'
import drawing from './launch.excalidraw?raw'

const original: DrawingElement[] = JSON.parse(drawing).elements

// On first creation only, arrange the four branches vertically around the
// rocket on portrait phones. Subsequent visits always use the saved drawing.
const shifts: Record<string, Point> = {
  Audience: [234, -197],
  'blue-rays': [234, -197],
  Channels: [-234, -199],
  Timeline: [237, 114],
  Goals: [-228, 114],
  'goals-rays': [-228, 114],
}
const paths: Record<string, Point[]> = {
  s1: [
    [0, 0],
    [-52, -76],
    [-61, -178],
  ],
  s2: [
    [0, 0],
    [60, -79],
    [67, -173],
  ],
  s3: [
    [0, 0],
    [-54, 51],
    [-67, 123],
  ],
  s4: [
    [0, 0],
    [61, 58],
    [71, 126],
  ],
}

export function starterDrawing(portrait: boolean) {
  if (!portrait) return original
  return original.map((el) => {
    const group = el.groupIds[0]?.split('-note')[0]
    const shift = shifts[group]
    if (shift) return { ...el, x: el.x + shift[0], y: el.y + shift[1] }
    if (el.type === 'arrow' && paths[el.id]) {
      const points = paths[el.id]
      return { ...el, points, width: Math.abs(points[2][0]), height: Math.abs(points[2][1]) }
    }
    return el
  })
}

export function starterLibrary(): LibraryItems {
  return ['rocket', 'launch-sparkles', 'Audience', 'Timeline', 'Channels', 'Goals'].map((group) => ({
    id: 'starter-' + group,
    status: 'unpublished',
    created: Date.now(),
    elements: original.filter((el) => el.groupIds.includes(group) && el.width < 150 && el.type !== 'text'),
  }))
}
