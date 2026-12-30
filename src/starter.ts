import type { DrawingElement, LibraryItems } from './model'
import drawing from './launch.excalidraw?raw'

const original: DrawingElement[] = JSON.parse(drawing).elements

export function starterLibrary(): LibraryItems {
  return ['rocket', 'launch-sparkles', 'Audience', 'Timeline', 'Channels', 'Goals'].map((group) => ({
    id: 'starter-' + group,
    status: 'unpublished',
    created: Date.now(),
    elements: original.filter((el) => el.groupIds.includes(group) && el.width < 150 && el.type !== 'text'),
  }))
}
