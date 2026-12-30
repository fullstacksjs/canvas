import handwriting from 'excalifont/fonts/Excalifont-Regular.woff2?url'
import {
  shape,
  shapes,
  defaults,
  filesFor,
  type DrawingContent,
  type Drawing,
  type DrawingElement,
  type Scene,
} from './model'
import { picture, svg } from './render'

export type Format = 'png' | 'svg' | 'excalidraw' | 'clipboard'

export function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function safeColor(value: unknown, fallback: string) {
  return typeof value === 'string' && CSS.supports('color', value) ? value : fallback
}

function point(value: unknown) {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)
}

function restore(element: DrawingElement): DrawingElement {
  const { type, x, y, width, height, points, scale, groupIds, boundElements } = element
  const path = type === 'line' || type === 'arrow' || type === 'freedraw'
  if (
    !shapes.includes(type) ||
    ![x, y, width, height].every(Number.isFinite) ||
    width < 0 ||
    height < 0 ||
    !element.id ||
    typeof element.id !== 'string' ||
    (path && !points?.length) ||
    (points != null && (!Array.isArray(points) || !points.every(point))) ||
    (scale != null && !point(scale)) ||
    (groupIds != null && (!Array.isArray(groupIds) || !groupIds.every((id) => typeof id === 'string'))) ||
    (boundElements != null &&
      (!Array.isArray(boundElements) || !boundElements.every((el) => typeof el?.id === 'string'))) ||
    ((type === 'text' || element.text != null) && typeof element.text !== 'string') ||
    [
      element.angle,
      element.strokeWidth,
      element.roughness,
      element.opacity,
      element.fontSize,
      element.lineHeight,
      element.seed,
      element.version,
      element.roundness?.value,
    ].some((n) => n != null && !Number.isFinite(n))
  )
    throw new Error('Invalid element')
  return {
    ...shape(type, [x, y]),
    ...element,
    groupIds: groupIds ?? [],
    strokeColor: safeColor(element.strokeColor, defaults.strokeColor),
    backgroundColor: safeColor(element.backgroundColor, 'transparent'),
  }
}

// Editable images can carry a compressed scene in SVG comments or PNG tEXt.
async function embeddedScene(file: File) {
  let payload: string | undefined
  if (/\.svg$/i.test(file.name)) {
    const content = await file.text()
    const encoded = content.match(/<!-- payload-start -->([\s\S]*?)<!-- payload-end -->/)?.[1]
    if (encoded) payload = atob(encoded)
  } else {
    const data = new DataView(await file.arrayBuffer())
    for (let i = 8; i + 12 <= data.byteLength;) {
      const length = data.getUint32(i)
      if (data.getUint32(i + 4) === 0x74455874) {
        const chunk = new Uint8Array(data.buffer, i + 8, length)
        const key = chunk.indexOf(0)
        if (new TextDecoder().decode(chunk.subarray(0, key)) === 'application/vnd.excalidraw+json') {
          payload = Array.from(chunk.subarray(key + 1), (byte) => String.fromCharCode(byte)).join('')
          break
        }
      }
      i += length + 12
    }
  }
  if (!payload) throw new Error('Missing drawing')
  const data = JSON.parse(payload)
  if (!data.encoded) return data
  const bytes = Uint8Array.from(data.encoded as string, (c) => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream()
  return new Response(
    data.compressed ? stream.pipeThrough(new DecompressionStream('deflate')) : stream,
  ).json()
}

export async function readBoard(file: File): Promise<Scene> {
  const data = /\.(svg|png)$/i.test(file.name) ? await embeddedScene(file) : JSON.parse(await file.text())
  return restoreDrawing(data)
}

export function pastedDrawing(text: string): Scene | File | null {
  const source = text.trim()
  if (source.startsWith('{')) {
    try {
      const data = JSON.parse(source)
      if (data.type && data.type !== 'excalidraw' && data.type !== 'excalidraw/clipboard') return null
      const scene = restoreDrawing(data)
      return scene.elements.length ? scene : null
    } catch {
      return null
    }
  }
  if (!source.startsWith('<')) return null
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) return null
  if (!root.namespaceURI) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  else if (root.namespaceURI !== 'http://www.w3.org/2000/svg') return null
  return new File([root.outerHTML], 'pasted.svg', { type: 'image/svg+xml' })
}

export function restoreDrawing(
  data: DrawingContent & { appState?: { viewBackgroundColor?: string } },
): Scene {
  if (!Array.isArray(data?.elements)) throw new Error('Missing drawing')
  const elements = data.elements.filter((el) => !el.isDeleted).map(restore)
  if (new Set(elements.map((el) => el.id)).size !== elements.length) throw new Error('Duplicate element ID')
  const files = filesFor(elements, data.files ?? {})
  for (const file of Object.values(files)) {
    if (typeof file?.dataURL !== 'string' || !/^data:image\//i.test(file.dataURL))
      throw new Error('Invalid image')
  }
  return { elements, files, background: safeColor(data.appState?.viewBackgroundColor, '#ffffff') }
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}

async function rasterize(blob: Blob) {
  const image = new Image()
  image.src = URL.createObjectURL(blob)
  try {
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = Math.min(2, 8192 / Math.max(image.width, image.height))
    canvas.width = Math.ceil(image.width * scale)
    canvas.height = Math.ceil(image.height * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject())))
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

export async function exportBoard(
  drawing: Drawing,
  name: string,
  format: Format,
  { background, customColor, dark }: { background: boolean; customColor?: string; dark: boolean },
) {
  const filename = name.replace(/[/\\:*?"<>|]/g, '-') + '.' + format
  if (format === 'excalidraw') {
    const json = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      source: location.origin,
      elements: drawing.elements,
      files: filesFor(drawing.elements, drawing.files),
      appState: { viewBackgroundColor: drawing.background },
    })
    download(new Blob([json], { type: 'application/vnd.excalidraw+json' }), filename)
    return
  }
  if (!drawing.elements.length) throw new Error('Empty drawing')
  const root = picture(drawing, 32, background ? customColor ?? drawing.background : undefined)
  // Keep the chosen color literal while applying the dark theme to the artwork.
  const filterTarget = background && customColor ? 'svg > g' : 'svg'
  const style = svg('style')
  const font = await dataURL(await (await fetch(handwriting)).blob())
  style.textContent =
    `@font-face{font-family:Excalifont;src:url(${font})}` +
    (dark ? filterTarget + ',image{filter:invert(93%) hue-rotate(180deg)}' : '')
  root.prepend(style)
  const blob = new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' })
  if (format === 'svg') download(blob, filename)
  else if (format === 'clipboard')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': rasterize(blob) })])
  else download(await rasterize(blob), filename)
}
