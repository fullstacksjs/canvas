import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CaptureUpdateAction, Excalidraw, newElementWith } from '@excalidraw/excalidraw'
import type {
  AppState,
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
  LibraryItems,
} from '@excalidraw/excalidraw/types'
import {
  AlertCircle,
  BadgeCheck,
  BookOpen,
  Check,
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
  Menu as MenuIcon,
  Palette,
  PenLine,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  Boards,
  Conflict,
  Session,
  STORAGE_NAMESPACE,
  initialView,
  newBoard,
  type Board,
  type Status,
} from './boards'
import { readBoard, exportBoard, type Format } from './files'
import { Toolbar, Item, Zoom, Settings, BoardDialog, type Menu } from './Toolbar'
import '@excalidraw/excalidraw/index.css'
import './styles.css'

type Dialog = 'rename' | 'delete' | 'clear'
type Workspace = {
  db: Boards | null
  board: Board
  library: LibraryItems
  switchBoard: (board: Board) => Promise<void>
}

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

const options: ExcalidrawProps['UIOptions'] = {
  canvasActions: { loadScene: false, saveToActiveFile: false, export: false },
  dockedSidebarBreakpoint: 10000,
}

function Editor({ db, board, library, switchBoard }: Workspace) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const [state, setState] = useState<AppState | null>(null)
  const [name, setName] = useState(board.name)
  const [status, setStatus] = useState<Status>(db ? 'Saved locally' : 'Save failed')
  const [session] = useState(() => new Session(board, db, setStatus))
  const [dots, setDots] = useState(() => preference('dots') !== 'off')
  const [menu, setMenu] = useState<Menu>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [list, setList] = useState<Awaited<ReturnType<Boards['list']>>>([])
  const [background, setBackground] = useState(true)
  const [selection, setSelection] = useState(false)
  const [loading, setLoading] = useState(false)
  const workspace = useRef<HTMLElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [initialData] = useState(() => ({
    elements: board.scene.elements,
    files: board.scene.files,
    libraryItems: library,
    appState: {
      ...initialView(board.scene),
      currentItemStrokeColor: '#22232a',
      currentItemStrokeWidth: 2,
      currentItemRoughness: 1,
      currentItemFillStyle: 'solid' as const,
      theme: preference('theme') === 'dark' ? ('dark' as const) : ('light' as const),
    },
  }))
  const failed = status === 'Board changed' || status === 'Save failed'
  const selected = !!state && Object.keys(state.selectedElementIds).length > 0
  const toast = (message: string) => api?.setToast({ message, duration: 4000, closable: true })

  useEffect(() => {
    document.title = name + ' · Canvas'
  }, [name])
  useEffect(() => {
    if (!api) return
    // The editor can update its scene before React delivers onChange.
    const capture = () => {
      const state = api.getAppState()
      if (!state.isLoading && state.width && state.height) {
        session.update(api.getSceneElementsIncludingDeleted(), state, api.getFiles())
      }
    }
    const commit = () => {
      capture()
      void session.flush()
    }
    const preserve = () => {
      capture()
      session.preserve()
    }
    const saveHidden = () => {
      if (document.hidden) void session.flush()
    }
    document.addEventListener('visibilitychange', saveHidden)
    window.addEventListener('pagehide', preserve)
    window.addEventListener('keyup', commit)
    window.addEventListener('pointerup', session.flush)
    return () => {
      document.removeEventListener('visibilitychange', saveHidden)
      window.removeEventListener('pagehide', preserve)
      window.removeEventListener('keyup', commit)
      window.removeEventListener('pointerup', session.flush)
    }
  }, [api, session])
  useEffect(() => {
    if (!menu) return
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target as Element).closest('[data-popup="' + menu + '"]')) setMenu(null)
    }
    document.addEventListener('pointerdown', closeOutside, true)
    return () => document.removeEventListener('pointerdown', closeOutside, true)
  }, [menu])

  useEffect(() => {
    if (!api) return
    const keyDown = (e: KeyboardEvent) => {
      if (dialog || api.getAppState().openDialog) return
      if (menu && e.key === 'Escape') {
        e.stopPropagation()
        setMenu(null)
        return
      }
      if (!e.metaKey && !e.ctrlKey) return
      if (e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopPropagation()
        if (e.shiftKey) setMenu('export')
        else
          session.flush().then((ok) => {
            if (ok) api.setToast({ message: 'Saved locally' })
          })
      }
      if (e.key.toLowerCase() === 'o') {
        e.preventDefault()
        e.stopPropagation()
        fileInput.current?.click()
      }
    }
    window.addEventListener('keydown', keyDown, true)
    return () => window.removeEventListener('keydown', keyDown, true)
  }, [api, dialog, menu, session])

  const lastUI = useRef('')
  const lastGrid = useRef('')
  const onChange: NonNullable<ExcalidrawProps['onChange']> = (elements, s, files) => {
    if (s.isLoading || !s.width || !s.height) return
    const view = session.update(elements, s, files)
    if (view) api?.updateScene({ appState: view })
    const gridKey = [s.scrollX, s.scrollY, s.zoom.value].join(',')
    if (gridKey !== lastGrid.current && workspace.current) {
      lastGrid.current = gridKey
      const zoom = s.zoom.value
      let spacing = 22 * zoom
      while (spacing < 17) spacing *= 2
      while (spacing > 36) spacing /= 2
      const style = workspace.current.style
      style.setProperty('--gap', Math.round(spacing) + 'px')
      style.setProperty(
        '--offset',
        ((s.scrollX * zoom) % spacing) + 'px ' + ((s.scrollY * zoom) % spacing) + 'px',
      )
    }
    const key = [
      s.width,
      s.height,
      s.activeTool.type,
      s.activeTool.locked,
      s.zoom.value,
      s.theme,
      s.openSidebar?.tab,
      s.zenModeEnabled,
      s.viewModeEnabled,
      s.objectsSnapModeEnabled,
      s.gridModeEnabled,
      s.viewBackgroundColor,
      s.openMenu,
      s.openDialog?.name,
      !!Object.keys(s.selectedElementIds).length,
    ].join('/')
    if (lastUI.current !== key) {
      lastUI.current = key
      setState(s)
      if (s.theme !== state?.theme) storePreference('theme', s.theme)
    }
  }

  function toggle(next: Menu) {
    if (menu === next) return setMenu(null)
    if (next === 'boards' && db)
      db.list()
        .then(setList)
        .catch(() => toast('Could not read local boards.'))
    if (next === 'export') setSelection(false)
    setMenu(next)
  }

  async function changeBoard(action: (store: Boards) => Promise<Board>, skipSave = false) {
    setMenu(null)
    if (loading || !db) return
    setLoading(true)
    try {
      if (!skipSave && !(await session.flush())) {
        toast('Save a copy or export this board before switching.')
        return
      }
      const next = await action(db)
      await switchBoard(next)
    } catch (error) {
      if (error instanceof Conflict) setStatus('Board changed')
      toast(
        error instanceof Conflict
          ? 'This board changed in another tab.'
          : 'Could not open the board. Check browser storage.',
      )
    } finally {
      setLoading(false)
    }
  }

  const create = () => changeBoard((store) => store.create('Untitled'))
  const copy = () => changeBoard((store) => store.create(name + ' (copy)', board.scene), failed)
  const openDialog = (action: Dialog) => {
    setMenu(null)
    setDialog(action)
  }
  const shortcuts = () => {
    setMenu(null)
    api?.updateScene({ appState: { openDialog: { name: 'help' } } })
  }

  function submit(value: string) {
    setDialog(null)
    if (dialog === 'rename' && value) {
      setName(value)
      void session.rename(value)
    } else if (dialog === 'delete') {
      void changeBoard((store) => store.remove(board), true)
    } else if (dialog === 'clear' && api) {
      api.updateScene({
        elements: api.getSceneElements().map((el) => newElementWith(el, { isDeleted: true })),
        appState: { selectedElementIds: {}, selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      })
    }
  }

  async function openFile(file: File) {
    setMenu(null)
    try {
      const scene = await readBoard(file)
      await changeBoard((store) => store.create(file.name.replace(/\.[^.]+$/, '') || 'Imported board', scene))
    } catch {
      toast('Could not read that file. Choose an Excalidraw drawing.')
    }
  }

  async function download(format: Format) {
    setMenu(null)
    if (!api) return
    try {
      await exportBoard(api, name, format, selected && selection && menu === 'export', background)
      if (format === 'clipboard') toast('Copied image to clipboard')
    } catch {
      toast(
        !api.getSceneElements().length
          ? 'Add something to your board first.'
          : format === 'clipboard'
            ? 'Could not copy. Check clipboard permissions.'
            : 'Could not export this drawing.',
      )
    }
  }

  const common = api && state ? { api, state, menu, toggle } : null
  const StatusIcon = failed ? AlertCircle : status === 'Saving…' ? LoaderCircle : CircleCheck
  const libraryOpen = state?.openSidebar?.tab === 'library'
  return (
    <main
      ref={workspace}
      className={
        'workspace ' +
        (state?.theme ?? initialData.appState.theme) +
        (dots && !state?.gridModeEnabled ? ' dotted' : '')
      }
      onDropCapture={(e) => {
        const file = e.dataTransfer.files[0]
        if (file && /\.(excalidraw|json)$/i.test(file.name)) {
          e.preventDefault()
          e.stopPropagation()
          void openFile(file)
        }
      }}
    >
      <Excalidraw
        name={name}
        excalidrawAPI={setApi}
        initialData={initialData}
        UIOptions={options}
        onChange={onChange}
        autoFocus
        handleKeyboardGlobally={!dialog}
        aiEnabled={false}
        validateEmbeddable={false}
        onLibraryChange={(items) => db?.setLibrary(items).catch(() => toast('Could not save your library.'))}
      />
      <input
        type="file"
        ref={fileInput}
        hidden
        accept=".excalidraw,.json,.png,.svg"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void openFile(file)
          e.target.value = ''
        }}
      />
      {common && !common.state.zenModeEnabled && (
        <div className="controls">
          <div className="document">
            <div data-popup="main">
              <button
                className="panel hamburger"
                title="Main menu"
                aria-label="Main menu"
                aria-expanded={menu === 'main'}
                onClick={() => toggle('main')}
              >
                <MenuIcon size={20} />
              </button>
              {menu === 'main' && (
                <div className="panel popover main-menu">
                  <Item icon={FilePlus2} onClick={create} disabled={!db}>
                    New board
                  </Item>
                  <Item icon={FolderOpen} onClick={() => toggle('boards')} disabled={!db}>
                    My boards
                  </Item>
                  <Item
                    icon={FileUp}
                    onClick={() => {
                      setMenu(null)
                      fileInput.current?.click()
                    }}
                    hint="Ctrl O"
                    disabled={!db}
                  >
                    Import file
                  </Item>
                  <Item icon={FileJson} onClick={() => download('excalidraw')}>
                    Save as .excalidraw
                  </Item>
                  <hr />
                  <Item
                    icon={Search}
                    onClick={() => {
                      setMenu(null)
                      common.api.toggleSidebar({ name: 'default', tab: 'search' })
                    }}
                  >
                    Find on canvas
                  </Item>
                  <Item icon={Keyboard} onClick={shortcuts} hint="?">
                    Keyboard shortcuts
                  </Item>
                  <Item icon={Trash2} danger onClick={() => openDialog('clear')}>
                    Clear canvas
                  </Item>
                  <hr />
                  <div className="swatch-heading">
                    <Palette size={16} /> Canvas background
                  </div>
                  <div className="swatches">
                    {['#ffffff', '#f8f9fa', '#fff9ed', '#f3f0ff', '#edf6ff', '#eafaf2'].map((color) => (
                      <button
                        key={color}
                        title={color}
                        aria-label={'Set background to ' + color}
                        style={{ backgroundColor: color }}
                        onClick={() => {
                          common.api.updateScene({
                            appState: { viewBackgroundColor: color },
                            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                          })
                        }}
                      >
                        {color === common.state.viewBackgroundColor && <Check size={15} />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div data-popup="boards" className="board-heading">
              <button
                className="title"
                title="Boards and board options"
                aria-expanded={menu === 'boards'}
                onClick={() => toggle('boards')}
                onDoubleClick={() => openDialog('rename')}
              >
                <span>{name}</span>
                <ChevronDown size={15} />
              </button>
              <div
                className={'status' + (failed ? ' error' : '')}
                role="status"
                title="Boards are stored in this browser. Export an editable file for a backup."
              >
                <StatusIcon size={13} className={status === 'Saving…' ? 'spinner' : ''} />
                {status}
              </div>
              {menu === 'boards' && (
                <div className="panel popover boards">
                  <Item icon={PenLine} onClick={() => openDialog('rename')}>
                    Rename
                  </Item>
                  <Item icon={Copy} onClick={copy} disabled={!db}>
                    Duplicate
                  </Item>
                  <Item icon={Trash2} danger onClick={() => openDialog('delete')} disabled={!db}>
                    Delete board
                  </Item>
                  <hr />
                  <div className="caption">My boards</div>
                  <div className="board-list">
                    {list.map((item) => (
                      <Item
                        key={item.id}
                        icon={item.id === board.id ? BadgeCheck : FileImage}
                        active={item.id === board.id}
                        onClick={() =>
                          item.id === board.id ? setMenu(null) : changeBoard((store) => store.open(item.id))
                        }
                      >
                        {item.id === board.id ? name : item.name}
                      </Item>
                    ))}
                  </div>
                  <hr />
                  <Item icon={Plus} onClick={create} disabled={!db}>
                    New board
                  </Item>
                </div>
              )}
            </div>
          </div>

          {!common.state.viewModeEnabled && <Toolbar {...common} />}

          <div className="actions">
            {!common.state.viewModeEnabled && (
              <button
                className="panel library"
                aria-label="Library"
                aria-pressed={libraryOpen}
                onClick={() =>
                  common.api.toggleSidebar({ name: 'default', tab: 'library', force: !libraryOpen })
                }
              >
                <BookOpen size={18} />
                <span>Library</span>
              </button>
            )}
            <div data-popup="export">
              <button
                className="primary export"
                aria-label="Export"
                aria-expanded={menu === 'export'}
                onClick={() => toggle('export')}
              >
                <Download size={18} />
                <span>Export</span>
              </button>
              {menu === 'export' && (
                <div className="panel popover export-menu">
                  <Item icon={FileJson} hint=".excalidraw" onClick={() => download('excalidraw')}>
                    Editable file
                  </Item>
                  <Item icon={FileImage} hint=".png" onClick={() => download('png')}>
                    PNG image
                  </Item>
                  <Item icon={PenTool} hint=".svg" onClick={() => download('svg')}>
                    SVG drawing
                  </Item>
                  <Item icon={Clipboard} onClick={() => download('clipboard')}>
                    Copy image
                  </Item>
                  <hr />
                  {selected && (
                    <label>
                      <input
                        type="checkbox"
                        checked={selection}
                        onChange={(e) => setSelection(e.target.checked)}
                      />{' '}
                      Selection only
                    </label>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={background}
                      onChange={(e) => setBackground(e.target.checked)}
                    />{' '}
                    Image background
                  </label>
                </div>
              )}
            </div>
          </div>

          <Zoom {...common} />
          <Settings
            api={common.api}
            state={common.state}
            dots={dots && !common.state.gridModeEnabled}
            onDots={() => {
              const next = !dots || common.state.gridModeEnabled
              if (common.state.gridModeEnabled)
                common.api.updateScene({ appState: { gridModeEnabled: false } })
              setDots(next)
              storePreference('dots', next ? 'on' : 'off')
            }}
            onTheme={() =>
              common.api.updateScene({
                appState: { theme: common.state.theme === 'dark' ? 'light' : 'dark' },
              })
            }
          />
          {common.state.viewModeEnabled && (
            <button
              className="panel exit-mode"
              onClick={() => common.api.updateScene({ appState: { viewModeEnabled: false } })}
            >
              <X size={15} /> View only
            </button>
          )}
        </div>
      )}
      {failed && (
        <div className="panel warning">
          {status === 'Board changed'
            ? 'Board changed in another tab. Save your edits separately.'
            : 'Storage unavailable. Export your work to keep it.'}
          {db && <button onClick={copy}>Save a copy</button>}
          <button onClick={() => download('excalidraw')}>Export file</button>
        </div>
      )}
      {dialog && <BoardDialog action={dialog} name={name} close={() => setDialog(null)} submit={submit} />}
      {loading && <div className="loading" />}
    </main>
  )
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
  const root = createRoot(document.getElementById('root')!)
  function show(board: Board) {
    root.render(
      <Editor
        key={board.id}
        board={board}
        db={db}
        library={library}
        switchBoard={async (next) => {
          if (db) library = await db.library()
          show(next)
        }}
      />,
    )
  }
  show(board)
}
void start()
