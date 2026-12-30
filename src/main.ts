import {
  AlertCircle,
  BadgeCheck,
  BookOpen,
  ChevronDown,
  CircleCheck,
  Clipboard,
  Copy,
  Download,
  FileImage,
  FileJson,
  FilePlus2,
  FileUp,
  PenTool,
  FolderOpen,
  Keyboard,
  LoaderCircle,
  Menu,
  Palette,
  PenLine,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide'
import { Boards, Conflict, Session, STORAGE_NAMESPACE, newBoard, type Board, type Status } from './boards'
import { Editor } from './editor'
import { bounds, center, uniqueId, type LibraryItems } from './model'
import { picture } from './render'
import { pastedDrawing, readBoard, restoreDrawing, exportBoard, type Format } from './files'
import { toolbar, help } from './toolbar'
import {
  boardDialog,
  button,
  checkbox,
  dialog,
  div,
  fileInput,
  icon,
  item,
  node,
  Popup,
  swatches,
} from './ui'
import './styles.css'
import type { BoardWorkspace } from './webmcp'

let active: BoardWorkspace

function storePreference(name: string, value: string) {
  try {
    localStorage.setItem(STORAGE_NAMESPACE + '-' + name, value)
  } catch {
    /* Optional preference */
  }
}
function preference(name: string) {
  try {
    return localStorage.getItem(STORAGE_NAMESPACE + '-' + name)
  } catch {
    return null
  }
}

function workspace(board: Board, db: Boards | null, library: LibraryItems) {
  const life = new AbortController()
  const { signal } = life
  const host = node('main', 'workspace')
  host.classList.toggle('dark', preference('theme') === 'dark')
  host.classList.toggle('dotted', preference('dots') !== 'off')
  document.getElementById('root')!.replaceChildren(host)
  const controls = div('controls')
  const popup = new Popup(signal)
  let failed = false
  let busy = false
  let timer: number
  const message = div('panel toast')
  message.role = 'status'
  function toast(text: string) {
    clearTimeout(timer)
    message.textContent = text
    host.append(message)
    timer = window.setTimeout(() => message.remove(), 4000)
  }
  const session = new Session(board, db, status)
  const editor = new Editor(host, board.scene, signal, session.update, toast)
  editor.smartGuides = preference('smartGuides') !== 'off'
  toolbar(editor, controls, popup, storePreference, saveToLibrary, find)
  const importer = fileInput('.excalidraw,.json,.png,.svg', openFile)
  const hamburger = button('Main menu', Menu, mainMenu, 'panel hamburger', 20)
  const title = node('button', 'title', node('span', '', board.name), icon(ChevronDown, 15))
  title.title = 'Boards and board options'
  title.onclick = boardsMenu
  title.ondblclick = rename
  const indicator = div('status')
  indicator.role = 'status'
  indicator.title = 'Boards are stored in this browser. Export an editable file for a backup.'
  const warning = div('panel warning')
  const libraryButton = button('Library', BookOpen, openLibrary, 'panel library')
  libraryButton.append(node('span', '', 'Library'))
  const saveButton = button('Export', Download, exportMenu, 'primary export')
  saveButton.append(node('span', '', 'Export'))
  controls.append(
    div('document', div('', hamburger), div('board-heading', title, indicator)),
    div('actions', libraryButton, div('', saveButton)),
  )
  host.append(importer, controls)
  document.title = board.name + ' · Canvas'
  status(db ? 'Saved locally' : 'Save failed')

  function status(value: Status) {
    failed = value === 'Board changed' || value === 'Save failed'
    indicator.classList.toggle('error', failed)
    const symbol = icon(failed ? AlertCircle : value === 'Saving…' ? LoaderCircle : CircleCheck, 13)
    if (value === 'Saving…') symbol.classList.add('spinner')
    indicator.replaceChildren(symbol, value)
    warning.remove()
    if (failed) {
      warning.replaceChildren(
        value === 'Board changed'
          ? 'Board changed in another tab. Save your edits separately.'
          : 'Storage unavailable. Export your work to keep it.',
      )
      if (db) warning.append(button('Save a copy', null, duplicate))
      warning.append(button('Export file', null, () => download('excalidraw')))
      host.append(warning)
    }
  }

  async function changeBoard(action: (store: Boards) => Promise<Board>, skipSave = false) {
    if (busy || !db || signal.aborted) return
    busy = true
    const loading = div('loading')
    host.append(loading)
    try {
      if (!skipSave && !(await session.flush())) {
        toast('Save a copy or export this board before switching.')
        return
      }
      const next = await action(db)
      life.abort()
      workspace(next, db, library)
      return next
    } catch (error) {
      if (error instanceof Conflict) status('Board changed')
      toast(
        error instanceof Conflict
          ? 'This board changed in another tab.'
          : 'Could not open the board. Check browser storage.',
      )
    } finally {
      loading.remove()
      busy = false
    }
  }
  function create() {
    return changeBoard((store) => store.create('Untitled'))
  }
  function duplicate() {
    return changeBoard((store) => store.create(board.name + ' (copy)', board.scene), failed)
  }
  function rename() {
    boardDialog(host, 'rename', board.name, (value) => {
      if (!value) return
      title.firstElementChild!.textContent = value
      document.title = value + ' · Canvas'
      void session.rename(value)
    })
  }
  async function openFile(file: File) {
    popup.close()
    try {
      const scene = await readBoard(file)
      await changeBoard((store) => store.create(file.name.replace(/\.[^.]+$/, '') || 'Imported board', scene))
    } catch {
      if (file.type.startsWith('image/')) await editor.image(file)
      else toast('Could not read that file. Choose an Excalidraw drawing.')
    }
  }

  function mainMenu() {
    popup.toggle(hamburger, 'main-menu', (menu) => {
      menu.append(
        item('New board', FilePlus2, create, { disabled: !db }),
        item('My boards', FolderOpen, boardsMenu, { disabled: !db }),
        item('Import file', FileUp, () => importer.click(), { hint: 'Ctrl O', disabled: !db }),
        item('Save as .excalidraw', FileJson, () => download('excalidraw')),
        node('hr'),
        item('Find on canvas', Search, find),
        item('Keyboard shortcuts', Keyboard, () => help(host), { hint: '?' }),
        item(
          'Clear canvas',
          Trash2,
          () => boardDialog(host, 'clear', board.name, () => editor.commit({ elements: [] })),
          { danger: true, disabled: editor.viewOnly },
        ),
        node('hr'),
        div('swatch-heading', icon(Palette, 16), 'Canvas background'),
        swatches(
          ['#ffffff', '#f8f9fa', '#fff9ed', '#f3f0ff', '#edf6ff', '#eafaf2'],
          editor.drawing.background,
          'Set background to',
          (color) => {
            popup.close()
            editor.commit({ background: color }, editor.selection)
          },
        ),
      )
    })
  }

  function boardsMenu() {
    popup.toggle(title, 'boards', (menu) => {
      const list = div('board-list')
      menu.append(
        item('Rename', PenLine, rename),
        item('Duplicate', Copy, duplicate, { disabled: !db }),
        item(
          'Delete board',
          Trash2,
          () =>
            boardDialog(host, 'delete', board.name, () => changeBoard((store) => store.remove(board), true)),
          { danger: true, disabled: !db },
        ),
        node('hr'),
        div('caption', 'My boards'),
        list,
        node('hr'),
        item('New board', Plus, create, { disabled: !db }),
      )
      db?.list()
        .then((boards) => {
          for (const entry of boards) {
            const active = entry.id === board.id
            list.append(
              item(
                active ? board.name : entry.name,
                active ? BadgeCheck : FileImage,
                () => {
                  if (!active) void changeBoard((store) => store.open(entry.id))
                },
                { active },
              ),
            )
          }
        })
        .catch(() => toast('Could not read local boards.'))
    })
  }

  let background = true
  let customColor: string | undefined
  async function download(format: Format, selection = false) {
    try {
      const drawing = selection ? { ...editor.drawing, elements: editor.selected } : editor.drawing
      await exportBoard(drawing, board.name, format, {
        background,
        customColor,
        dark: host.classList.contains('dark'),
      })
      if (format === 'clipboard') toast('Copied image to clipboard')
    } catch {
      toast(
        !editor.drawing.elements.length
          ? 'Add something to your board first.'
          : format === 'clipboard'
            ? 'Could not copy. Check clipboard permissions.'
            : 'Could not export this drawing.',
      )
    }
  }

  function exportMenu() {
    popup.toggle(saveButton, 'export-menu', (menu) => {
      let selection = false
      menu.append(
        item('Editable file', FileJson, () => download('excalidraw', selection), { hint: '.excalidraw' }),
        item('PNG image', FileImage, () => download('png', selection), { hint: '.png' }),
        item('SVG drawing', PenTool, () => download('svg', selection), { hint: '.svg' }),
        item('Copy image', Clipboard, () => download('clipboard', selection)),
        node('hr'),
      )
      if (editor.selection.size)
        menu.append(checkbox('Selection only', false, (value) => (selection = value)))
      const color = node('input')
      color.type = 'color'
      color.ariaLabel = 'Export background color'
      const caption = node('span')
      const reset = button('Use canvas background', null, () => {
        customColor = undefined
        updateColor()
      })
      reset.textContent = 'Reset'
      const row = div('export-color', node('label', '', color, caption), reset)
      function updateColor() {
        row.hidden = !background
        color.value = customColor ?? editor.drawing.background
        caption.textContent = customColor ?? 'Canvas color'
        reset.disabled = !customColor
      }
      color.oninput = () => {
        customColor = color.value
        updateColor()
      }
      updateColor()
      menu.append(
        checkbox('Image background', background, (value) => {
          background = value
          updateColor()
        }),
        row,
      )
    })
  }

  function find() {
    popup.close()
    const { modal, form } = dialog(host, 'Find on canvas')
    const input = node('input')
    input.type = 'search'
    input.placeholder = 'Search text'
    input.ariaLabel = 'Search text'
    const results = div('search-results')
    function search() {
      results.replaceChildren()
      for (const el of editor.drawing.elements) {
        if (!el.text?.toLowerCase().includes(input.value.toLowerCase())) continue
        results.append(
          button(el.text, null, () => {
            modal.close()
            const [x, y] = center(bounds([el]))
            editor.moveCamera({ x, y, zoom: Math.max(1, editor.camera.zoom) })
            if (!editor.viewOnly) editor.select([el.id])
          }),
        )
      }
      if (!results.childElementCount) results.append('No matches')
    }
    input.oninput = search
    form.onsubmit = (e) => {
      e.preventDefault()
      results.querySelector('button')?.click()
    }
    form.append(input, results)
    search()
    modal.showModal()
    input.focus()
  }

  function saveToLibrary() {
    if (!editor.selection.size) return
    library.unshift({
      id: uniqueId(),
      status: 'unpublished',
      created: Date.now(),
      ...editor.selectionContent(),
    })
    persistLibrary()
    openLibrary()
  }
  function persistLibrary() {
    db?.setLibrary(library).catch(() => toast('Could not save your library.'))
  }
  function openLibrary() {
    popup.toggle(libraryButton, 'library-menu', (menu) => {
      const grid = div('library-grid')
      menu.append(
        div(
          'dialog-heading',
          node('h2', '', 'Library'),
          button('Close', X, () => popup.close()),
        ),
        grid,
      )
      for (const entry of library) {
        const insert = button(
          'Insert library item',
          null,
          () => {
            popup.close()
            editor.insert(entry, [editor.camera.x, editor.camera.y])
          },
          'insert-item',
        )
        insert.replaceChildren(picture(entry, 6))
        const unit = div('library-item', insert)
        unit.append(
          button(
            'Remove library item',
            X,
            () => {
              library.splice(library.indexOf(entry), 1)
              persistLibrary()
              unit.remove()
            },
            'remove-item',
            13,
          ),
        )
        grid.append(unit)
      }
      menu.append(item('Add selection', Plus, saveToLibrary, { disabled: !editor.selection.size }))
    })
  }

  function canEdit() {
    return !busy && !host.querySelector('dialog[open]') && !document.activeElement?.matches('input,textarea')
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!canEdit() || (!e.metaKey && !e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key === 'o' && db) {
        e.preventDefault()
        importer.click()
      }
      if (key === 's') {
        e.preventDefault()
        if (e.shiftKey) exportMenu()
        else
          session.flush().then((ok) => {
            if (ok) toast('Saved locally')
          })
      }
    },
    { signal },
  )
  function copy(e: ClipboardEvent) {
    if (!canEdit() || !editor.selection.size || !e.clipboardData) return
    e.preventDefault()
    const data = editor.selectionContent()
    e.clipboardData.setData('application/x-canvas', JSON.stringify(data))
    e.clipboardData.setData(
      'text/plain',
      data.elements
        .map((el) => el.text)
        .filter(Boolean)
        .join('\n'),
    )
    if (e.type === 'cut') editor.remove()
  }
  window.addEventListener('copy', copy, { signal })
  window.addEventListener('cut', copy, { signal })
  window.addEventListener(
    'paste',
    async (e) => {
      if (!canEdit() || !e.clipboardData || editor.viewOnly) return
      const data = e.clipboardData
      const content = data.getData('application/x-canvas')
      const text = data.getData('text/plain')
      const at: [number, number] = [editor.camera.x, editor.camera.y]
      const drawing = content ? null : pastedDrawing(text)
      const image = data.files[0]
      if (!content && !text && !image?.type.startsWith('image/')) return
      e.preventDefault()
      if (content) {
        try {
          editor.insert(restoreDrawing(JSON.parse(content)), at)
        } catch {
          toast('Could not paste this drawing.')
        }
      } else if (drawing instanceof File) {
        const scene = await readBoard(drawing).catch(() => null)
        if (signal.aborted || editor.viewOnly) return
        if (scene?.elements.length) editor.insert(scene, at)
        else await editor.image(drawing, at)
      } else if (drawing) editor.insert(drawing, at)
      else if (image?.type.startsWith('image/')) await editor.image(image, at)
      else editor.editText(at, undefined, text)
    },
    { signal },
  )
  host.ondragover = (e) => e.preventDefault()
  host.ondrop = (e) => {
    e.preventDefault()
    const file = e.dataTransfer?.files[0]
    if (!file || !canEdit()) return
    if (/\.(excalidraw|json)$/i.test(file.name)) void openFile(file)
    else if (file.type.startsWith('image/')) void editor.image(file, editor.world([e.clientX, e.clientY]))
  }
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) void session.flush()
    },
    { signal },
  )
  window.addEventListener(
    'pagehide',
    () => {
      editor.finishText()
      session.preserve()
    },
    { signal },
  )
  window.addEventListener('keyup', session.flush, { signal })
  window.addEventListener('pointerup', session.flush, { signal })
  if (db) {
    active = {
      db, session, editor, changeBoard,
      ready: () => !signal.aborted && canEdit() && !host.matches(':active') && !editor.viewOnly,
    }
  }
}

async function start() {
  let db: Boards | null = null
  let board: Board
  let library: LibraryItems = []
  try {
    db = await Boards.connect()
    board = await db.start()
    library = await db.library()
  } catch {
    db = null
    board = newBoard('Untitled')
  }
  workspace(board, db, library)
  if (db && ('modelContext' in document || 'modelContext' in navigator)) {
    const { registerBoardTools } = await import('./webmcp')
    registerBoardTools(() => active)
  }
}
void start()
