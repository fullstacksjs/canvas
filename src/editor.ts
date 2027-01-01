import {
  bounds,
  center,
  copies,
  defaults,
  edit,
  filesFor,
  fitCamera,
  shape,
  updateFrames,
  type Camera,
  type Drawing,
  type DrawingElement,
  type DrawingContent,
  type Point,
  type Scene,
  type Style,
  type Tool,
} from './model'
import { fontFamily, measureText, renderElement, svg } from './render'
import { dataURL } from './files'
import { followTargets, syncBindings } from './connectors'
import { bindGestures, drawSelection } from './gestures'

export class Editor {
  readonly surface = svg('svg', {
    class: 'surface',
    role: 'application',
    'aria-label': 'Drawing canvas',
    tabindex: 0,
  })
  onChange?: () => void
  onZoom?: (zoom: number) => void
  private displayed?: Drawing['elements']
  private hasCamera: boolean
  private ink = svg('g')
  readonly overlay = svg('g')
  private nodes = new WeakMap<DrawingElement, SVGGElement>()
  private past: Drawing[] = []
  private future: Drawing[] = []
  private editing?: HTMLTextAreaElement
  drawing: Drawing
  camera: Camera
  selection = new Set<string>()
  tool: Tool = 'selection'
  locked = false
  snap = false
  smartGuides = true
  viewOnly = false
  style = { ...defaults }
  fontSize = 22

  constructor(
    readonly host: HTMLElement,
    scene: Scene,
    readonly signal: AbortSignal,
    private save: (scene: Scene) => void,
    readonly toast: (message: string) => void,
  ) {
    this.drawing = { elements: scene.elements, files: scene.files, background: scene.background }
    this.camera = scene.camera ?? fitCamera(scene.elements)
    this.hasCamera = !!scene.camera
    this.surface.append(this.ink, this.overlay)
    this.preview()
    this.viewport()
    host.append(this.surface)
    bindGestures(this)
    window.addEventListener(
      'resize',
      () => {
        if (this.editing) return
        this.viewport(this.hasCamera ? this.camera : fitCamera(this.drawing.elements))
      },
      { signal },
    )
  }

  get selected() {
    if (!this.selection.size) return []
    return this.drawing.elements.filter((el) => this.selection.has(el.id))
  }
  selectionContent() {
    const elements = this.selected
    return { elements, files: filesFor(elements, this.drawing.files) }
  }

  get canUndo() {
    return this.past.length > 0
  }
  get canRedo() {
    return this.future.length > 0
  }

  world([x, y]: Point): Point {
    const c = this.camera
    return [c.x + (x - innerWidth / 2) / c.zoom, c.y + (y - innerHeight / 2) / c.zoom]
  }

  private viewport(camera = this.camera) {
    const { zoom } = camera
    const zoomChanged = zoom !== this.camera.zoom
    this.camera = camera
    if (zoomChanged) {
      this.onZoom?.(zoom)
      this.highlight(this.selected)
    }
    const [x, y] = this.world([0, 0])
    this.surface.setAttribute('viewBox', [x, y, innerWidth / zoom, innerHeight / zoom].join(' '))
    let spacing = 22 * zoom
    while (spacing < 17) spacing *= 2
    while (spacing > 36) spacing /= 2
    this.host.style.setProperty('--gap', spacing + 'px')
    this.host.style.setProperty('--offset', ((-x * zoom) % spacing) + 'px ' + ((-y * zoom) % spacing) + 'px')
  }

  moveCamera(camera: Camera) {
    if (camera.x === this.camera.x && camera.y === this.camera.y && camera.zoom === this.camera.zoom) return
    this.finishText()
    this.hasCamera = true
    this.viewport(camera)
    this.save({ ...this.drawing, camera })
  }

  zoomTo(value: number, at: Point = [innerWidth / 2, innerHeight / 2]) {
    const zoom = Math.min(30, Math.max(0.1, Math.round(value * 100) / 100))
    const [x, y] = this.world(at)
    this.moveCamera({ x: x - (at[0] - innerWidth / 2) / zoom, y: y - (at[1] - innerHeight / 2) / zoom, zoom })
  }

  activate(tool: Tool) {
    this.finishText()
    this.tool = tool
    this.select([])
    this.surface.focus({ preventScroll: true })
  }

  select(ids: Iterable<string>) {
    this.selection = new Set(ids)
    this.preview()
    this.onChange?.()
  }

  highlight(selected: DrawingElement[]) {
    this.overlay.replaceChildren()
    if (selected.length) drawSelection(this.overlay, selected, this.camera.zoom)
  }

  // Reuse unchanged SVG groups, including large inline images, during drags.
  preview(elements = this.drawing.elements, selection = this.selection) {
    this.surface.style.backgroundColor = this.drawing.background
    if (elements !== this.displayed) {
      this.displayed = elements
      const children = this.ink.children
      elements.forEach((el, index) => {
        let node = this.nodes.get(el)
        if (!node) {
          node = renderElement(el, this.drawing.files, true)
          this.nodes.set(el, node)
        }
        const current = children[index]
        if (!current) this.ink.append(node)
        else if (node !== current) current.replaceWith(node)
      })
      while (children.length > elements.length) this.ink.lastChild!.remove()
    }
    this.highlight(selection.size ? elements.filter((el) => selection.has(el.id)) : [])
  }

  private apply(drawing: Drawing, ids: Iterable<string>) {
    this.drawing = drawing
    this.hasCamera = true
    this.select(ids)
    this.save({ ...drawing, camera: this.camera })
  }

  commit(changes: Partial<Drawing>, ids: Iterable<string> = []) {
    if (this.viewOnly) return
    this.past.push(this.drawing)
    if (this.past.length > 100) this.past.shift()
    this.future = []
    const next = { ...this.drawing, ...changes }
    if (changes.elements) {
      const connected = followTargets(changes.elements, this.drawing.elements)
      next.elements = syncBindings(updateFrames(connected, this.drawing.elements))
      next.files = filesFor(next.elements, next.files)
    }
    this.apply(next, ids)
  }

  history(redo = false) {
    if (this.viewOnly) return
    const next = (redo ? this.future : this.past).pop()
    if (!next) return
    const stack = redo ? this.past : this.future
    stack.push(this.drawing)
    this.apply(next, [])
  }

  updateSelection(change: (el: DrawingElement) => DrawingElement) {
    if (!this.selection.size) return this.onChange?.()
    this.commit(
      { elements: this.drawing.elements.map((el) => (this.selection.has(el.id) ? change(el) : el)) },
      this.selection,
    )
  }

  setStyle(change: (style: Style) => Partial<Style>) {
    Object.assign(this.style, change(this.style))
    this.updateSelection((el) => edit(el, change(el)))
  }

  remove() {
    if (this.selection.size)
      this.commit({ elements: this.drawing.elements.filter((el) => !this.selection.has(el.id)) })
  }

  insert({ elements, files }: DrawingContent = this.selectionContent(), position?: Point) {
    if (!elements.length) return
    const [x, y] = center(bounds(elements))
    const added = copies(elements, position ? position[0] - x : 16, position ? position[1] - y : 16)
    this.tool = 'selection'
    this.commit(
      { elements: [...this.drawing.elements, ...added], files: { ...this.drawing.files, ...files } },
      added.map((el) => el.id),
    )
  }

  async image(file: File, [x, y]: Point = [this.camera.x, this.camera.y]) {
    try {
      const image = new Image()
      image.src = await dataURL(file)
      await image.decode()
      if (this.signal.aborted) return
      const scale = Math.min(
        1,
        (innerWidth * 0.6) / image.width / this.camera.zoom,
        (innerHeight * 0.6) / image.height / this.camera.zoom,
      )
      const width = image.width * scale,
        height = image.height * scale
      const el = shape('image', [x - width / 2, y - height / 2])
      const asset = { id: el.id, dataURL: image.src, mimeType: file.type, created: Date.now() }
      const item = {
        ...el,
        width,
        height,
        fileId: asset.id,
        scale: [1, 1] as Point,
        status: 'saved',
        crop: null,
      }
      this.tool = 'selection'
      this.commit(
        { elements: [...this.drawing.elements, item], files: { ...this.drawing.files, [asset.id]: asset } },
        [el.id],
      )
    } catch {
      this.toast('Could not open this image.')
    }
  }

  finishText() {
    this.editing?.blur()
  }

  editText(point: Point, existing?: DrawingElement, initial = '') {
    this.finishText()
    const el = existing ?? {
      ...shape('text', point, this.style),
      fontSize: this.fontSize,
      fontFamily: 5,
      lineHeight: 1.25,
      textAlign: 'left',
      verticalAlign: 'top',
      autoResize: true,
      containerId: null,
    }
    this.select([])
    const input = document.createElement('textarea')
    this.editing = input
    input.className = 'text-editor'
    input.ariaLabel = 'Edit text'
    input.value = el.text ?? initial
    input.wrap = 'off'
    const { x, y, zoom } = this.camera
    Object.assign(input.style, {
      left: innerWidth / 2 + (el.x - x) * zoom + 'px',
      top: innerHeight / 2 + (el.y - y) * zoom + 'px',
      color: el.strokeColor,
      fontFamily: fontFamily(el),
      fontSize: (el.fontSize ?? 22) * zoom + 'px',
      lineHeight: String(el.lineHeight ?? 1.25),
      transform: 'rotate(' + el.angle + 'rad)',
    })
    const resize = () => {
      const { width, height } = measureText(el, input.value)
      input.style.width = Math.max(50, width * zoom + 10) + 'px'
      input.style.height = height * zoom + 6 + 'px'
    }
    resize()
    input.oninput = resize
    input.onkeydown = (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
        e.preventDefault()
        input.blur()
      }
    }
    const original = this.nodes.get(el)
    if (original) original.style.visibility = 'hidden'
    input.onblur = () => {
      this.editing = undefined
      input.remove()
      if (original) original.style.visibility = ''
      if (!this.locked) this.tool = 'selection'
      if (input.value === el.text || (!existing && !input.value.trim())) {
        this.select(existing ? [el.id] : [])
        return
      }
      const { elements } = this.drawing
      if (!input.value.trim()) return this.commit({ elements: elements.filter((item) => item !== el) })
      const updated = edit(el, measureText(el, input.value))
      const next = existing ? elements.map((item) => (item === el ? updated : item)) : [...elements, updated]
      this.commit({ elements: next }, [el.id])
    }
    this.host.append(input)
    input.focus()
    if (existing) input.select()
    if (initial) input.blur()
  }
}
