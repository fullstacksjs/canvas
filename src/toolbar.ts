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
  AlignCenterHorizontal,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  CircleHelp,
  Magnet,
  Undo2,
  Redo2,
  Trash2,
  Copy,
  Group,
  Ungroup,
  BringToFront,
  SendToBack,
  X,
  BookPlus,
  type IconNode,
} from 'lucide'
import { align, alignmentItems, type Alignment } from './alignment'
import type { Editor } from './editor'
import { defaults, edit, fitCamera, uniqueId, type Tool } from './model'
import { measureText, shapeFill, svg } from './render'
import { button, dialog, div, fileInput, icon, item, node, Popup, swatches } from './ui'

const tools: [Tool, IconNode, string, string, string?][] = [
  ['hand', Hand, 'Hand', 'H'],
  ['selection', MousePointer2, 'Select', '1', 'v'],
  ['rectangle', Square, 'Rectangle', '2', 'r'],
  ['diamond', Diamond, 'Diamond', '3', 'd'],
  ['ellipse', Circle, 'Ellipse', '4', 'o'],
  ['arrow', MoveUpRight, 'Arrow', '5', 'a'],
  ['line', Slash, 'Line', '6', 'l'],
  ['freedraw', Pencil, 'Draw', '7', 'p'],
  ['text', Type, 'Text', '8', 't'],
  ['image', Image, 'Image', '9'],
  ['eraser', Eraser, 'Eraser', '0', 'e'],
]
const extras: typeof tools = [
  ['frame', Frame, 'Frame', 'F'],
  ['laser', Pointer, 'Laser pointer', 'K'],
]

const shortcuts = new Map<string, Tool>()
for (const [tool, , , key, alias] of [...tools, ...extras]) {
  shortcuts.set(key.toLowerCase(), tool)
  if (alias) shortcuts.set(alias, tool)
}

const alignments: (Alignment & { label: string; icon: IconNode; key: string })[] = [
  { label: 'Align left', icon: AlignStartVertical, key: 'A', axis: 'x', anchor: 0 },
  { label: 'Align horizontal centers', icon: AlignCenterVertical, key: 'H', axis: 'x', anchor: 0.5 },
  { label: 'Align right', icon: AlignEndVertical, key: 'D', axis: 'x', anchor: 1 },
  { label: 'Align top', icon: AlignStartHorizontal, key: 'W', axis: 'y', anchor: 0 },
  { label: 'Align vertical centers', icon: AlignCenterHorizontal, key: 'V', axis: 'y', anchor: 0.5 },
  { label: 'Align bottom', icon: AlignEndHorizontal, key: 'S', axis: 'y', anchor: 1 },
  { label: 'Distribute horizontal spacing', icon: AlignHorizontalSpaceBetween, key: 'H', axis: 'x', anchor: 'spacing' },
  { label: 'Distribute vertical spacing', icon: AlignVerticalSpaceBetween, key: 'V', axis: 'y', anchor: 'spacing' },
]

export function help(host: HTMLElement) {
  const { modal, form } = dialog(host, 'Keyboard shortcuts')
  for (const [label, key] of [
    ['Select / Hand', 'V / H'],
    ['Rectangle / Diamond / Ellipse', 'R / D / O'],
    ['Arrow / Line', 'A / L'],
    ['Draw / Text / Image / Eraser', 'P / T / 9 / E'],
    ['Frame / Laser pointer', 'F / K'],
    ['Pan', 'Space + drag'],
    ['Zoom', 'Ctrl + scroll'],
    ['Constrain proportions', 'Shift + drag'],
    ['Undo / Redo', 'Ctrl Z / Ctrl Shift Z'],
    ['Duplicate', 'Ctrl D'],
    ['Group / Ungroup', 'Ctrl G / Ctrl Shift G'],
    ['Align left / center / right', 'Alt A / H / D'],
    ['Align top / middle / bottom', 'Alt W / V / S'],
    ['Distribute horizontally / vertically', 'Ctrl Alt H / V'],
    ['Find on canvas', 'Ctrl F'],
    ['Fit drawing', 'Shift 1'],
    ['Zen mode', 'Alt Z'],
    ['View only', 'Alt R'],
    ['Import / Save / Export', 'Ctrl O / S / Shift S'],
  ])
    form.append(div('shortcut', label, node('kbd', '', key)))
  form.append(node('p', '', 'On Mac, use Option for Alt and ⌘ for Ctrl. Distribution uses Control + Option.'))
  modal.showModal()
}

function group(editor: Editor, remove: boolean) {
  const id = uniqueId()
  editor.updateSelection((el) =>
    edit(el, { groupIds: remove ? el.groupIds.slice(0, -1) : [...el.groupIds, id] }),
  )
}

const palette = [
  { name: 'Ink', stroke: defaults.strokeColor, fill: '#e1e4ed' },
  { name: 'Rose', stroke: '#c63250', fill: '#ffc9c9' },
  { name: 'Green', stroke: '#087c59', fill: '#b2f2d5' },
  { name: 'Blue', stroke: '#1966bd', fill: '#b7dcff' },
  { name: 'Amber', stroke: '#b45309', fill: '#ffec99' },
  { name: 'Violet', stroke: '#6840cf', fill: '#d9c8ff' },
]

function matchingFill(stroke: string) {
  return palette.find((color) => color.stroke === stroke.toLowerCase())?.fill ?? palette[0].fill
}

function properties(editor: Editor, addToLibrary: () => void) {
  const selected = editor.selected
  const first = selected[0]
  const style = first ?? editor.style
  const panel = div('panel properties')
  const type = first?.type ?? editor.tool
  if (type !== 'image') {
    panel.append(
      'Color',
      swatches(
        palette.map(({ name, stroke }) => ({ name, value: stroke })),
        style.strokeColor.toLowerCase(),
        'Set color to',
        (strokeColor) => editor.setStyle(({ backgroundColor }) => ({
          strokeColor,
          backgroundColor: backgroundColor === 'transparent' ? 'transparent' : matchingFill(strokeColor),
        })),
      ),
    )
    if (['rectangle', 'ellipse', 'diamond', 'line'].includes(type)) {
      const fills = div('choices fills')
      const active = style.backgroundColor === 'transparent' ? 'none' : style.fillStyle
      for (const [fillStyle, label] of [
        ['none', 'No fill'],
        ['hachure', 'Hachure fill'],
        ['cross-hatch', 'Cross-hatch fill'],
        ['solid', 'Solid fill'],
      ]) {
        const control = button(label, null, () =>
          editor.setStyle(({ strokeColor, backgroundColor }) =>
            fillStyle === 'none'
              ? { backgroundColor: 'transparent' }
              : {
                  fillStyle,
                  backgroundColor: backgroundColor === 'transparent' ? matchingFill(strokeColor) : backgroundColor,
                },
          ),
        )
        const sample = svg('svg', { width: 16, height: 16, 'aria-hidden': 'true' })
        sample.append(svg('rect', {
          x: 0.75, y: 0.75, width: 14.5, height: 14.5, rx: 2.5,
          stroke: 'currentColor', 'stroke-width': 1.5,
          fill: fillStyle === 'none' ? 'none' : shapeFill(sample, 'currentColor', fillStyle, 4),
        }))
        control.replaceChildren(sample)
        control.ariaPressed = String(active === fillStyle)
        fills.append(control)
      }
      panel.append('Background style', fills)
    }
    const choices = div('choices')
    if (type === 'text') {
      for (const size of [16, 22, 28, 36]) {
        const control = button(String(size), null, () => {
          editor.fontSize = size
          editor.updateSelection((el) =>
            el.type === 'text'
              ? edit(el, { fontSize: size, ...measureText({ ...el, fontSize: size }, el.text ?? '') })
              : el,
          )
        })
        control.ariaPressed = String((first?.fontSize ?? editor.fontSize) === size)
        choices.append(control)
      }
      panel.append('Font size', choices)
    } else {
      for (const width of [1, 2, 4, 8]) {
        const control = button('Stroke width ' + width, null, () => editor.setStyle(() => ({ strokeWidth: width })))
        const line = node('i', 'stroke-width')
        line.style.height = width + 'px'
        control.replaceChildren(line)
        control.ariaPressed = String(style.strokeWidth === width)
        choices.append(control)
      }
      panel.append('Stroke width', choices)
      const patterns = div('choices')
      for (const strokeStyle of ['solid', 'dashed', 'dotted']) {
        const control = button(strokeStyle, null, () => editor.setStyle(() => ({ strokeStyle })))
        const line = node('i')
        line.style.borderTop = '2px ' + strokeStyle
        control.replaceChildren(line)
        control.ariaPressed = String(style.strokeStyle === strokeStyle)
        patterns.append(control)
      }
      panel.append('Stroke style', patterns)
    }
  }
  if (first) {
    const actions = div(
      'choices',
      button('Send to back', SendToBack, () => order(false)),
      button('Bring to front', BringToFront, () => order(true)),
      button('Duplicate selection', Copy, () => editor.insert()),
      button('Add to library', BookPlus, addToLibrary),
      button('Delete selection', Trash2, () => editor.remove()),
    )
    if (selected.length > 1) {
      const grouped =
        !!first.groupIds.length && selected.every((el) => el.groupIds.at(-1) === first.groupIds.at(-1))
      actions.prepend(
        button(grouped ? 'Ungroup' : 'Group', grouped ? Ungroup : Group, () => group(editor, grouped)),
      )

      const items = alignmentItems(selected)
      const alignment = div('choices')
      const spacing = div('choices')
      for (const action of alignments) {
        const distribute = action.anchor === 'spacing'
        if (items.length < (distribute ? 3 : 2)) continue
        const control = button(action.label, action.icon, () => align(editor, items, action))
        control.title += ` (${distribute ? 'Ctrl+' : ''}Alt+${action.key})`
        const row = distribute ? spacing : alignment
        row.append(control)
      }
      if (alignment.childElementCount) panel.append('Align', alignment)
      if (spacing.childElementCount) panel.append('Distribute spacing', spacing)
    }
    panel.append('Actions', actions)
  }
  function order(front: boolean) {
    const rest = editor.drawing.elements.filter((el) => !editor.selection.has(el.id))
    editor.commit({ elements: front ? [...rest, ...selected] : [...selected, ...rest] }, editor.selection)
  }
  return panel
}

export function toolbar(
  editor: Editor,
  controls: HTMLElement,
  popup: Popup,
  preference: (name: string, value: string) => void,
  addToLibrary: () => void,
  find: () => void,
) {
  const { host, signal } = editor
  const images = fileInput('image/*', (file) => editor.image(file))
  const activate = (tool: Tool) => {
    popup.close()
    if (tool === 'image') images.click()
    else editor.activate(tool)
  }
  const bar = div('panel tools')
  bar.role = 'toolbar'
  bar.ariaLabel = 'Drawing tools'
  const dock = div('tool-dock', bar)
  const controlsByTool = tools.map(([tool, symbol, label, key]) => {
    const control = button(label, symbol, () => activate(tool), 'tool ' + tool, 20)
    control.title = label + ' (' + key + ')'
    if (tool === 'selection') control.firstElementChild!.setAttribute('fill', 'currentColor')
    if (tool !== 'hand') {
      const small = node('small', '', key)
      small.ariaHidden = 'true'
      control.append(small)
    }
    bar.append(control)
    return { tool, control }
  })
  const more = button(
    'More tools',
    Shapes,
    () =>
      popup.toggle(more, 'more-tools', (menu) => {
        for (const [tool, symbol, label, hint] of [
          ...tools.filter((_, i) => controlsByTool[i].control.hidden),
          ...extras,
        ]) {
          menu.append(item(label, symbol, () => activate(tool), { hint, active: editor.tool === tool }))
        }
        menu.append(
          node('hr'),
          item(
            'Keep tool active',
            editor.locked ? LockKeyhole : LockKeyholeOpen,
            () => {
              editor.locked = !editor.locked
              refresh()
            },
            { active: editor.locked },
          ),
        )
      }),
    'tool more',
    21,
  )
  const lock = icon(LockKeyhole, 11)
  lock.classList.add('lock-indicator')
  bar.append(node('i', 'divider'), more)

  const fit = () => editor.moveCamera(fitCamera(editor.drawing.elements))
  const out = button('Zoom out', Minus, () => editor.zoomTo(editor.camera.zoom - 0.1))
  const zoomIn = button('Zoom in', Plus, () => editor.zoomTo(editor.camera.zoom + 0.1))
  const percent = button(
    'Zoom level',
    null,
    () =>
      popup.toggle(percent, 'zoom-menu', (menu) => {
        menu.append(item('Zoom to fit', Scan, fit), node('hr'))
        for (const value of [0.25, 0.5, 0.75, 1, 1.5, 2, 4]) {
          menu.append(
            item(value * 100 + '%', null, () => editor.zoomTo(value), {
              active: editor.camera.zoom === value,
            }),
          )
        }
      }),
    'percentage',
  )
  const zoom = div('panel zoom', out, percent, zoomIn, node('i', 'divider'), button('Zoom to fit', Scan, fit))
  const undo = button('Undo', Undo2, () => editor.history())
  const redo = button('Redo', Redo2, () => editor.history(true))
  const history = div('panel undo-redo-buttons', undo, redo)
  const dots = button('Toggle dot grid', Grid2X2, () => {
    const enabled = host.classList.toggle('dotted')
    dots.ariaPressed = String(enabled)
    preference('dots', enabled ? 'on' : 'off')
  })
  dots.ariaPressed = String(host.classList.contains('dotted'))
  const guides = button('Toggle smart guides', AlignCenterHorizontal, () => {
    editor.smartGuides = !editor.smartGuides
    guides.ariaPressed = String(editor.smartGuides)
    preference('smartGuides', editor.smartGuides ? 'on' : 'off')
  })
  guides.ariaPressed = String(editor.smartGuides)
  const snap = button('Snap to objects', Magnet, () => {
    editor.snap = !editor.snap
    snap.ariaPressed = String(editor.snap)
  })
  snap.ariaPressed = String(editor.snap)
  const theme = button('Toggle dark mode', host.classList.contains('dark') ? Sun : Moon, () => {
    const dark = host.classList.toggle('dark')
    theme.replaceChildren(icon(dark ? Sun : Moon))
    preference('theme', dark ? 'dark' : 'light')
  })
  const settings = div(
    'settings',
    div('panel', dots, guides, snap, theme),
    button('Keyboard shortcuts', CircleHelp, () => help(host), 'panel help'),
  )
  function viewMode() {
    editor.viewOnly = !editor.viewOnly
    editor.activate('selection')
  }
  const exit = button('View only', X, viewMode, 'panel exit-mode')
  exit.append('View only')
  controls.append(images, dock, zoom, history, settings, exit)
  let panel: HTMLElement | undefined
  editor.onZoom = (zoom) => {
    percent.textContent = Math.round(zoom * 100) + '%'
    out.disabled = zoom <= 0.1
    zoomIn.disabled = zoom >= 30
  }
  function refresh() {
    const { tool, viewOnly } = editor
    host.classList.toggle('view-only', viewOnly)
    exit.hidden = !viewOnly
    history.hidden = dock.hidden = viewOnly
    editor.surface.dataset.tool = viewOnly ? 'hand' : tool
    const narrow = innerHeight > 520
    for (const { tool: id, control } of controlsByTool) {
      control.hidden =
        narrow &&
        ((innerWidth < 510 && ['image', 'eraser'].includes(id)) ||
          (innerWidth < 366 && ['diamond', 'line'].includes(id)))
      control.ariaPressed = String(tool === id)
    }
    more.ariaPressed = String(!controlsByTool.some((c) => c.tool === tool && !c.control.hidden))
    if (editor.locked) more.append(lock)
    else lock.remove()
    undo.disabled = !editor.canUndo
    redo.disabled = !editor.canRedo
    panel?.remove()
    if (
      !viewOnly &&
      (editor.selection.size ||
        ['rectangle', 'ellipse', 'diamond', 'line', 'arrow', 'text', 'freedraw'].includes(tool))
    ) {
      panel = properties(editor, addToLibrary)
      controls.append(panel)
    }
  }
  editor.onChange = refresh
  editor.onZoom(editor.camera.zoom)
  refresh()
  window.addEventListener('resize', refresh, { signal })

  window.addEventListener(
    'keydown',
    (e) => {
      if (host.querySelector('dialog[open]') || (e.target as Element).closest('textarea,input')) return
      const key = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (key === 'escape') {
        if (popup.escape()) return
        controls.hidden = false
        if (editor.viewOnly) viewMode()
        else editor.activate('selection')
      } else if (e.altKey && key === 'z') controls.hidden = !controls.hidden
      else if (e.altKey && key === 'r') viewMode()
      else if (key === '?') help(host)
      else if (mod && key === 'f') find()
      else if (mod && ['+', '=', '-', '0'].includes(key))
        editor.zoomTo(key === '0' ? 1 : editor.camera.zoom + (key === '-' ? -0.1 : 0.1))
      else if (e.shiftKey && e.code === 'Digit1') fit()
      else if (editor.viewOnly) return
      else if (e.altKey) {
        if (e.shiftKey || e.metaKey || editor.selection.size < 2) return
        const action = alignments.find(
          (entry) => e.code === 'Key' + entry.key && e.ctrlKey === (entry.anchor === 'spacing'),
        )
        if (!action) return
        align(editor, alignmentItems(editor.selected), action)
      } else if (mod && key === 'a')
        editor.select(editor.drawing.elements.filter((el) => !el.locked).map((el) => el.id))
      else if (mod && key === 'd') editor.insert()
      else if (mod && key === 'g') group(editor, e.shiftKey)
      else if (mod && (key === 'z' || key === 'y')) editor.history(e.shiftKey || key === 'y')
      else if (mod) return
      else if (key === 'delete' || key === 'backspace') editor.remove()
      else if (key.startsWith('arrow') && editor.selection.size) {
        const step = e.shiftKey ? 10 : 1
        editor.updateSelection((el) =>
          edit(el, {
            x: el.x + (key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0),
            y: el.y + (key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0),
          }),
        )
      } else {
        const tool = shortcuts.get(key)
        if (!tool) return
        activate(tool)
      }
      e.preventDefault()
    },
    { signal },
  )
}
