import { z } from 'zod'
import type { Board, Boards, Session } from './boards'
import type { Editor } from './editor'
import { edit, pointBounds, shape, updateFrames, type DrawingElement, type Point } from './model'
import { measureText } from './render'

export interface BoardWorkspace {
  db: Boards
  session: Session
  editor: Editor
  ready(): boolean
  changeBoard(action: (store: Boards) => Promise<Board>): Promise<Board | undefined>
}

interface ModelContext {
  registerTool(tool: {
    name: string
    description: string
    inputSchema: object
    annotations: { readOnlyHint: boolean; untrustedContentHint: boolean }
    execute(input: unknown): Promise<unknown>
  }): void | Promise<void>
}

const id = z.string().min(1)
const color = z.string().regex(/^(#[0-9a-fA-F]{6}|transparent)$/)
const coordinate = z.number().min(-1e6).max(1e6)
const size = z.number().positive().max(1e6)
const fields = {
  x: coordinate,
  y: coordinate,
  width: size,
  height: size,
  angle: z.number().describe('Rotation in radians'),
  strokeColor: color,
  backgroundColor: color,
  strokeWidth: z.number().positive().max(100),
  opacity: z.number().min(0).max(100),
  text: z.string().min(1).max(20000),
  fontSize: z.number().positive().max(1000),
  fontFamily: z.union([z.literal(5), z.literal(6)]).describe('5 for handwriting, 6 for Inter'),
  textAlign: z.enum(['left', 'center', 'right']),
  lineHeight: z.number().min(0.5).max(4),
  groupIds: z.array(id).max(20),
  roughness: z.number().min(0).max(3),
  cornerRadius: z.number().min(0).max(1000),
  points: z
    .array(z.array(coordinate).length(2))
    .min(2)
    .max(10000)
    .describe('Path of [dx,dy] offsets from x,y, beginning with [0,0]'),
}
const add = z
  .strictObject(fields)
  .partial()
  .extend({
    type: z.enum(['rectangle', 'ellipse', 'diamond', 'frame', 'text', 'arrow', 'line', 'freedraw']),
    x: coordinate,
    y: coordinate,
  })
const patch = z.strictObject(fields).partial().extend({ id })
const create = z.strictObject({
  name: z.string().trim().min(1).max(200),
  background: color.optional(),
  elements: z.array(add).max(1000).optional(),
})
const changes = z.strictObject({
  boardId: id,
  revision: z.number().int().nonnegative(),
  add: z.array(add).max(1000).optional(),
  update: z.array(patch).optional(),
  remove: z.array(id).optional(),
  background: color.optional(),
})

function applyFields(el: DrawingElement, values: Partial<z.infer<typeof add>>) {
  const { points, cornerRadius, ...rest } = values
  const next = { ...el, ...rest }
  if (cornerRadius !== undefined) {
    if (el.type !== 'rectangle') throw new Error('Only rectangles accept cornerRadius')
    next.roundness = cornerRadius ? { type: 3, value: cornerRadius } : null
  }
  const resizeText =
    values.text !== undefined ||
    values.fontSize !== undefined ||
    values.fontFamily !== undefined ||
    values.lineHeight !== undefined
  const path = ['arrow', 'line', 'freedraw'].includes(el.type)
  if (points && !path) throw new Error('Only paths accept points')
  if (el.type !== 'text' && (resizeText || values.textAlign !== undefined))
    throw new Error('Text and font settings require a text element')
  if ((path || el.type === 'text') && (values.width !== undefined || values.height !== undefined))
    throw new Error('Path and text dimensions are calculated automatically')
  if (path && (points || !el.points)) {
    if (!points || points[0][0] || points[0][1]) throw new Error('Supply points starting at [0,0]')
    next.points = points as Point[]
    const { width, height } = pointBounds(next.points)
    return { ...next, width, height }
  }
  if (el.type === 'text') {
    if (!next.text) throw new Error('Text requires a text value')
    if (resizeText) return { ...next, ...measureText(next, next.text) }
  } else if (!path && (!next.width || !next.height)) throw new Error('Supply width and height')
  return next
}

function build(input: z.infer<typeof add>) {
  const el = shape(input.type, [input.x, input.y])
  if (el.type === 'text')
    Object.assign(el, {
      fontSize: 22,
      fontFamily: 5,
      lineHeight: 1.25,
      textAlign: 'left',
      verticalAlign: 'top',
      autoResize: true,
    })
  return applyFields(el, input)
}

function summary({ id, name, revision }: Board) {
  return { id, name, revision }
}

function modify(editor: Editor, input: z.infer<typeof changes>) {
  const { update = [], remove = [], add = [], background } = input
  const ids = [...remove, ...update.map((item) => item.id)]
  if (!ids.length && !add.length && !background) throw new Error('Supply at least one change')
  const existing = new Map(editor.drawing.elements.map((el) => [el.id, el]))
  if (new Set(ids).size !== ids.length) throw new Error('Target each element only once')
  for (const id of ids) {
    const el = existing.get(id)
    if (!el || el.locked) throw new Error('Missing or locked element: ' + id)
  }
  for (const id of remove) existing.delete(id)
  for (const { id, ...values } of update) {
    if (!Object.keys(values).length) throw new Error('Specify fields to update')
    const el = existing.get(id)!
    existing.set(id, edit(el, applyFields(el, values)))
  }
  const added = add.map(build)
  editor.commit({
    elements: [...existing.values(), ...added],
    background: background ?? editor.drawing.background,
  })
  return added.map((el) => el.id)
}

const geometry =
  'Use canvas pixels, x right and y down. Supply width and height for boxes, text for labels, points for paths. Use #RRGGBB colors.'

export function registerBoardTools(current: () => BoardWorkspace) {
  const context =
    (document as Document & { modelContext?: ModelContext }).modelContext ??
    (navigator as Navigator & { modelContext?: ModelContext }).modelContext
  if (!context?.registerTool) return

  let writing = false
  async function register<T extends z.ZodObject>(
    name: string,
    description: string,
    schema: T,
    readOnly: boolean,
    run: (workspace: BoardWorkspace, input: z.infer<T>) => Promise<unknown>,
  ) {
    await context!.registerTool({
      name,
      description,
      inputSchema: z.toJSONSchema(schema, { target: 'draft-7' }),
      annotations: { readOnlyHint: readOnly, untrustedContentHint: true },
      async execute(input) {
        const args = schema.parse(input)
        const workspace = current()
        if (readOnly) return run(workspace, args)
        if (writing || !workspace.ready()) throw new Error('Canvas is busy or view-only')
        writing = true
        try {
          return await run(workspace, args)
        } finally {
          writing = false
        }
      },
    })
  }

  async function saved({ session }: BoardWorkspace) {
    if (!(await session.flush()))
      throw new Error('Could not save. Check the board for a storage error or conflict.')
    return session.board
  }

  void Promise.all([
    register(
      'list_boards',
      'List local Canvas boards and identify the active board.',
      z.strictObject({}),
      true,
      async ({ db, session }) => ({
        activeId: session.board.id,
        boards: (await db.list()).map(({ id, name, revision }) => ({ id, name, revision })),
      }),
    ),
    register(
      'read_board',
      'Read board elements and IDs without switching. Defaults to the active board. Image bytes omitted.',
      z.strictObject({ boardId: id.optional() }),
      true,
      async (workspace, { boardId }) => {
        const board =
          boardId && boardId !== workspace.session.board.id
            ? await workspace.db.open(boardId, false)
            : await saved(workspace)
        const { elements, background } = board.scene
        return {
          ...summary(board),
          background,
          elements: elements.map((el) => ({
            id: el.id,
            type: el.type,
            x: el.x,
            y: el.y,
            width: el.width,
            height: el.height,
            angle: el.angle,
            strokeColor: el.strokeColor,
            backgroundColor: el.backgroundColor,
            strokeWidth: el.strokeWidth,
            opacity: el.opacity,
            points: el.points,
            text: el.text,
            fontSize: el.fontSize,
            fontFamily: el.fontFamily,
            textAlign: el.textAlign,
            lineHeight: el.lineHeight,
            roughness: el.roughness,
            cornerRadius:
              el.type === 'rectangle' ? (el.roundness ? (el.roundness.value ?? 24) : 0) : undefined,
            groupIds: el.groupIds,
            frameId: el.frameId,
            startBinding: el.startBinding,
            endBinding: el.endBinding,
            locked: el.locked,
          })),
        }
      },
    ),
    register(
      'open_board',
      'Switch to a saved Canvas board before editing it.',
      z.strictObject({ boardId: id }),
      false,
      async (workspace, { boardId }) => {
        const board =
          boardId === workspace.session.board.id
            ? await saved(workspace)
            : await workspace.changeBoard((db) => db.open(boardId))
        if (!board) throw new Error('Unable to open board')
        return summary(board)
      },
    ),
    register(
      'create_board',
      'Create and open a new editable board. ' + geometry,
      create,
      false,
      async (workspace, { name, elements = [], background = '#ffffff' }) => {
        const drawing = updateFrames(elements.map(build), [])
        const board = await workspace.changeBoard((db) =>
          db.create(name, { elements: drawing, background, files: {} }),
        )
        if (!board) throw new Error('Unable to create board')
        return { ...summary(board), added: drawing.map((el) => el.id) }
      },
    ),
    register(
      'edit_board',
      'Edit the active board in one undo step. Use id and revision from read_board. Update by element ID. ' +
        geometry,
      changes,
      false,
      async (workspace, input) => {
        const board = await saved(workspace)
        if (!workspace.ready() || board.id !== input.boardId || board.revision !== input.revision)
          throw new Error('Board changed. Read the active board again.')
        const added = modify(workspace.editor, input)
        await saved(workspace)
        return { ...summary(board), added }
      },
    ),
  ]).catch((error) => console.warn('Canvas WebMCP registration failed', error))
}
