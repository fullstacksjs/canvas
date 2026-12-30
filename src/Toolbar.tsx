import type { AppState, ExcalidrawImperativeAPI, ToolType } from '@excalidraw/excalidraw/types'
import {
  Hand,
  MousePointer2,
  Square,
  Diamond,
  Circle,
  MoveUpRight,
  Slash,
  Pencil,
  Type,
  Image,
  Eraser,
  Shapes,
  LockKeyholeOpen,
  LockKeyhole,
  Frame,
  Pointer,
  Scan,
  Plus,
  Minus,
  Moon,
  Sun,
  Grid2X2,
  CircleHelp,
  Magnet,
  Check,
  X,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'

type Tool = [ToolType, LucideIcon, string, string]
const tools: Tool[] = [
  ['hand', Hand, 'Hand', 'H'],
  ['selection', MousePointer2, 'Select', '1'],
  ['rectangle', Square, 'Rectangle', '2'],
  ['diamond', Diamond, 'Diamond', '3'],
  ['ellipse', Circle, 'Ellipse', '4'],
  ['arrow', MoveUpRight, 'Arrow', '5'],
  ['line', Slash, 'Line', '6'],
  ['freedraw', Pencil, 'Draw', '7'],
  ['text', Type, 'Text', '8'],
  ['image', Image, 'Image', '9'],
  ['eraser', Eraser, 'Eraser', '0'],
]
export type Menu = 'main' | 'boards' | 'tools' | 'export' | 'zoom' | null
export type Toggle = (name: Menu) => void
type API = ExcalidrawImperativeAPI
interface Props {
  api: API
  state: AppState
  menu: Menu
  toggle: Toggle
}

export function Item({
  icon: Icon,
  children,
  onClick,
  hint,
  active,
  danger,
  disabled,
}: {
  icon: LucideIcon
  children: ReactNode
  onClick: () => void
  hint?: string
  active?: boolean
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button className={'item' + (danger ? ' danger' : '')} onClick={onClick} disabled={disabled}>
      <Icon size={17} />
      <span>{children}</span>
      {hint && <kbd>{hint}</kbd>}
      {active && <Check size={16} className="check" />}
    </button>
  )
}

export function Toolbar({ api, state, menu, toggle }: Props) {
  const { type, locked } = state.activeTool
  const narrow = state.width < 510 && state.height > 520
  const overflow = narrow ? ['image', 'eraser'] : []
  if (narrow && state.width < 366) overflow.push('diamond', 'line')
  const visible = tools.filter(([tool]) => !overflow.includes(tool))
  const hidden = tools.filter(([tool]) => overflow.includes(tool))
  const activate = (type: ToolType) => {
    toggle(null)
    api.setActiveTool(type === 'image' ? { type, insertOnCanvasDirectly: true } : { type })
  }
  const lock = () => {
    toggle(null)
    api.updateScene({ appState: { activeTool: { ...state.activeTool, locked: !locked } } })
  }
  return (
    <div className="tool-dock" data-popup="tools">
      <div className="panel tools" role="toolbar" aria-label="Drawing tools">
        {visible.map(([tool, Icon, label, key]) => (
          <button
            key={tool}
            className={'tool ' + tool}
            aria-label={label}
            title={label + ' (' + key + ')'}
            aria-pressed={type === tool}
            onClick={() => activate(tool)}
          >
            <Icon size={20} fill={tool === 'selection' ? 'currentColor' : 'none'} />
            {tool !== 'hand' && <small aria-hidden>{key}</small>}
          </button>
        ))}
        <i className="divider" />
        <button
          className="tool more"
          title="More tools"
          aria-label="More tools"
          aria-pressed={!visible.some((t) => t[0] === type) || menu === 'tools'}
          aria-expanded={menu === 'tools'}
          onClick={() => toggle('tools')}
        >
          <Shapes size={21} />
          {locked && <LockKeyhole className="lock-indicator" size={11} />}
        </button>
      </div>
      {menu === 'tools' && (
        <div className="panel popover more-tools">
          {hidden.map(([tool, Icon, label]) => (
            <Item key={tool} icon={Icon} active={type === tool} onClick={() => activate(tool)}>
              {label}
            </Item>
          ))}
          <Item icon={Frame} hint="F" active={type === 'frame'} onClick={() => activate('frame')}>
            Frame
          </Item>
          <Item icon={Pointer} hint="K" active={type === 'laser'} onClick={() => activate('laser')}>
            Laser pointer
          </Item>
          <hr />
          <Item icon={locked ? LockKeyhole : LockKeyholeOpen} active={locked} onClick={lock}>
            Keep tool active
          </Item>
          <Item
            icon={Magnet}
            active={state.objectsSnapModeEnabled}
            onClick={() => {
              api.updateScene({
                appState: { objectsSnapModeEnabled: !state.objectsSnapModeEnabled, gridModeEnabled: false },
              })
              toggle(null)
            }}
          >
            Snap to objects
          </Item>
        </div>
      )}
    </div>
  )
}

function zoomTo(api: API, value: number) {
  const { width, height, zoom, scrollX, scrollY } = api.getAppState()
  const next = Math.min(30, Math.max(0.1, Math.round(value * 100) / 100))
  const offset = (1 / next - 1 / zoom.value) / 2
  api.updateScene({
    appState: {
      scrollX: scrollX + width * offset,
      scrollY: scrollY + height * offset,
      zoom: { value: next as AppState['zoom']['value'] },
    },
  })
}

export function Zoom({ api, state, menu, toggle }: Props) {
  const level = state.zoom.value
  const fit = () => {
    toggle(null)
    if (api.getSceneElements().length) {
      api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.78, animate: true })
    } else zoomTo(api, 1)
  }
  return (
    <div className="panel zoom" data-popup="zoom">
      <button
        aria-label="Zoom out"
        title="Zoom out"
        onClick={() => zoomTo(api, level - 0.1)}
        disabled={level <= 0.1}
      >
        <Minus />
      </button>
      <button
        className="percentage"
        title="Zoom level"
        aria-label="Zoom level"
        aria-expanded={menu === 'zoom'}
        onClick={() => toggle('zoom')}
      >
        {Math.round(level * 100)}%
      </button>
      <button
        aria-label="Zoom in"
        title="Zoom in"
        onClick={() => zoomTo(api, level + 0.1)}
        disabled={level >= 30}
      >
        <Plus />
      </button>
      <i className="divider" />
      <button aria-label="Zoom to fit" title="Zoom to fit" onClick={fit}>
        <Scan />
      </button>
      {menu === 'zoom' && (
        <div className="panel popover zoom-menu">
          <Item icon={Scan} onClick={fit}>
            Zoom to fit
          </Item>
          <hr />
          {[0.25, 0.5, 0.75, 1, 1.5, 2, 4].map((scale) => (
            <button
              key={scale}
              className="item"
              onClick={() => {
                zoomTo(api, scale)
                toggle(null)
              }}
            >
              <span>{scale * 100}%</span>
              {level === scale && <Check size={16} className="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Settings({
  api,
  state,
  dots,
  onDots,
  onTheme,
}: {
  api: API
  state: AppState
  dots: boolean
  onDots: () => void
  onTheme: () => void
}) {
  const ThemeIcon = state.theme === 'dark' ? Sun : Moon
  return (
    <div className="settings">
      <div className="panel">
        <button aria-label="Toggle dot grid" title="Toggle dot grid" aria-pressed={dots} onClick={onDots}>
          <Grid2X2 />
        </button>
        <button aria-label="Toggle dark mode" title="Toggle dark mode" onClick={onTheme}>
          <ThemeIcon />
        </button>
      </div>
      <button
        className="panel help"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
        onClick={() => api.updateScene({ appState: { openDialog: { name: 'help' } } })}
      >
        <CircleHelp />
      </button>
    </div>
  )
}

export function BoardDialog({
  action,
  name,
  close,
  submit,
}: {
  action: 'rename' | 'delete' | 'clear'
  name: string
  close: () => void
  submit: (name: string) => void
}) {
  const verb = { rename: 'Rename', delete: 'Delete', clear: 'Clear' }[action]
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal()
      }}
      onCancel={close}
      aria-label={verb + ' board'}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const value = new FormData(e.currentTarget).get('name')
          submit(typeof value === 'string' ? value.trim() : name)
        }}
      >
        <div className="dialog-heading">
          <h2>{verb} board</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {action === 'rename' ? (
          <input
            autoFocus
            aria-label="Board name"
            name="name"
            defaultValue={name}
            onFocus={(e) => e.target.select()}
            maxLength={100}
            required
            pattern=".*\S.*"
          />
        ) : (
          <p>
            {action === 'delete'
              ? 'Permanently delete “' + name + '” from this browser?'
              : 'Remove everything from “' + name + '”? You can undo this change.'}
          </p>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className={'primary' + (action !== 'rename' ? ' destructive' : '')}>
            {action === 'rename' ? 'Save' : verb}
          </button>
        </div>
      </form>
    </dialog>
  )
}
