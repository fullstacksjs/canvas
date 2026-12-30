import {
  exportToBlob,
  exportToClipboard,
  exportToSvg,
  loadFromBlob,
  serializeAsJSON,
} from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { Scene } from './boards'

export type Format = 'png' | 'svg' | 'excalidraw' | 'clipboard'

export async function readBoard(file: File): Promise<Scene> {
  const { elements, files, appState } = await loadFromBlob(file, null, null)
  return { elements, files, background: appState.viewBackgroundColor }
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}

export async function exportBoard(
  api: ExcalidrawImperativeAPI,
  name: string,
  format: Format,
  selection: boolean,
  background: boolean,
) {
  const state = api.getAppState()
  const files = api.getFiles()
  const selected = state.selectedElementIds
  const elements = api
    .getSceneElements()
    .filter(
      (el) =>
        !selection ||
        selected[el.id] ||
        (el.frameId && selected[el.frameId]) ||
        (el.type === 'text' && el.containerId && selected[el.containerId]),
    )
  const filename = name.replace(/[/\\:*?"<>|]/g, '-') + '.' + format
  if (format === 'excalidraw') {
    const json = serializeAsJSON(elements, state, files, 'local')
    download(new Blob([json], { type: 'application/vnd.excalidraw+json' }), filename)
    return
  }
  if (!elements.length) throw new Error('Add something to the board first.')
  const options = {
    elements,
    files,
    exportPadding: 32,
    appState: {
      viewBackgroundColor: state.viewBackgroundColor,
      exportBackground: background,
      exportWithDarkMode: state.theme === 'dark',
    },
  }
  if (format === 'clipboard') {
    await exportToClipboard({ ...options, type: 'png' })
  } else if (format === 'svg') {
    const svg = await exportToSvg(options)
    download(new Blob([svg.outerHTML], { type: 'image/svg+xml' }), filename)
  } else {
    download(
      await exportToBlob({
        ...options,
        mimeType: 'image/png',
        getDimensions: (w: number, h: number) => {
          const scale = Math.min(2, 8192 / Math.max(w, h))
          return { width: Math.ceil(w * scale), height: Math.ceil(h * scale), scale }
        },
      }),
      filename,
    )
  }
}
