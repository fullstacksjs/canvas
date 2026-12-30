import { getNonDeletedElements, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawLinearElement } from '@excalidraw/excalidraw/element/types'
import type { LibraryItems } from '@excalidraw/excalidraw/types'
import drawing from './launch.excalidraw?raw'

const original: ExcalidrawElement[] = JSON.parse(drawing).elements

// On first creation only, arrange the four branches vertically around the
// rocket on portrait phones. Subsequent visits always use the saved drawing.
const shifts: Record<string, [number, number]> = {
  Audience: [234, -197],
  'blue-rays': [234, -197],
  Channels: [-234, -199],
  Timeline: [237, 114],
  Goals: [-228, 114],
  'goals-rays': [-228, 114],
}
const paths: Record<string, number[][]> = {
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
  const elements = portrait
    ? original.map((el) => {
        const group = el.groupIds[0]?.split('-note')[0]
        const shift = shifts[group]
        if (shift) return { ...el, x: el.x + shift[0], y: el.y + shift[1] }
        if (el.type === 'arrow' && paths[el.id]) {
          const points = paths[el.id] as unknown as ExcalidrawLinearElement['points']
          return { ...el, points, width: Math.abs(points[2][0]), height: Math.abs(points[2][1]) }
        }
        return el
      })
    : original
  return restoreElements(elements, null)
}

export function starterLibrary(): LibraryItems {
  return ['rocket', 'launch-sparkles', 'Audience', 'Timeline', 'Channels', 'Goals'].map((group) => ({
    id: 'starter-' + group,
    status: 'unpublished',
    created: Date.now(),
    elements: getNonDeletedElements(
      original.filter((el) => el.groupIds.includes(group) && el.width < 150 && el.type !== 'text'),
    ),
  }))
}
