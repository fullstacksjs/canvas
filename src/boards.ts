import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { uniqueId, type LibraryItems, type Scene } from './model'
import { starterDrawing, starterLibrary } from './starter'

type BoardInfo = { id: string; name: string; updated: number; revision: number; editId?: string }
export type Board = BoardInfo & { scene: Scene }

interface Storage extends DBSchema {
  boards: { key: string; value: BoardInfo }
  scenes: { key: string; value: Scene }
  drafts: { key: string; value: Board }
  settings: { key: 'current' | 'library'; value: string | LibraryItems }
}

const blank = (): Scene => ({ elements: [], files: {}, background: '#ffffff' })
// Keep the original storage namespace so existing boards, drafts and preferences remain accessible.
export const STORAGE_NAMESPACE = 'sketchboard'
const draftPrefix = STORAGE_NAMESPACE + '-draft-'

export function newBoard(name: string, scene = blank()): Board {
  return { id: uniqueId(), name, updated: Date.now(), revision: 0, scene }
}

export class Conflict extends Error {}

export class Boards {
  constructor(private db: IDBPDatabase<Storage>) {}

  static async connect() {
    const db = await openDB<Storage>(STORAGE_NAMESPACE, 2, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          database.createObjectStore('boards', { keyPath: 'id' })
          database.createObjectStore('scenes')
          database.createObjectStore('settings')
        }
        database.createObjectStore('drafts', { keyPath: 'editId' })
      },
    })
    return new Boards(db)
  }

  async start() {
    await this.recover()
    const current = await this.db.get('settings', 'current')
    if (typeof current === 'string') return this.open(current)
    const portrait = window.innerWidth < 640 && window.innerHeight > window.innerWidth
    const scene = { ...blank(), elements: starterDrawing(portrait) }
    return this.create('Product launch', scene)
  }

  // Browsers can abort IndexedDB transactions on navigation, even after put().
  // Journal only unfinished edits synchronously. Large boards may exceed the
  // localStorage quota, so also support a single explicit IndexedDB commit.
  preserve(board: Board) {
    try {
      localStorage.setItem(draftPrefix + board.editId, JSON.stringify(board))
      return
    } catch {
      /* Try IndexedDB when web storage is unavailable or full. */
    }
    const tx = this.db.transaction('drafts', 'readwrite')
    void Promise.all([tx.store.put(board), tx.done]).catch(() => {})
    tx.commit?.()
  }

  private async recover() {
    const tx = this.db.transaction(['drafts', 'boards', 'scenes'], 'readwrite')
    const drafts = tx.objectStore('drafts')
    const boards = tx.objectStore('boards')
    const pending = await drafts.getAll()
    const recovered: string[] = []
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(draftPrefix)) continue
        const draft: Board = JSON.parse(localStorage.getItem(key)!)
        if (draft?.editId && draft.id && Array.isArray(draft.scene?.elements)) {
          pending.push(draft)
          recovered.push(key)
        }
      }
    } catch {
      /* Browser storage can be restricted independently of IndexedDB. */
    }
    for (const { scene, ...info } of pending) {
      const current = await boards.get(info.id)
      if (current?.editId === info.editId) continue
      if (current?.revision !== info.revision) {
        info.id = uniqueId()
        info.name += ' (recovered)'
      }
      await boards.put({ ...info, updated: Date.now(), revision: info.revision + 1 })
      await tx.objectStore('scenes').put(scene, info.id)
    }
    await drafts.clear()
    await tx.done
    for (const key of recovered) localStorage.removeItem(key)
  }

  async list() {
    return (await this.db.getAll('boards')).sort((a, b) => b.updated - a.updated)
  }

  async open(id: string, activate = true): Promise<Board> {
    const tx = this.db.transaction(['boards', 'scenes', 'settings'], activate ? 'readwrite' : 'readonly')
    const info = await tx.objectStore('boards').get(id)
    const scene = await tx.objectStore('scenes').get(id)
    if (!info || !scene) throw new Error('Board no longer exists')
    if (activate) await tx.objectStore('settings').put!(id, 'current')
    await tx.done
    return { ...info, scene }
  }

  async create(name: string, scene?: Scene) {
    const board = newBoard(name, scene)
    const { scene: data, ...info } = board
    const tx = this.db.transaction(['boards', 'scenes', 'settings'], 'readwrite')
    await Promise.all([
      tx.objectStore('boards').add(info),
      tx.objectStore('scenes').add(data, info.id),
      tx.objectStore('settings').put(info.id, 'current'),
      tx.done,
    ])
    return board
  }

  async save(board: Board) {
    const { scene, ...info } = board
    const tx = this.db.transaction(['boards', 'scenes'], 'readwrite')
    const boards = tx.objectStore('boards')
    const previous = await boards.get(info.id)
    if (previous?.revision !== info.revision) throw new Conflict()
    info.updated = Date.now()
    info.revision++
    const writes = [boards.put(info), tx.objectStore('scenes').put(scene, info.id)]
    tx.commit?.()
    await Promise.all([...writes, tx.done])
    board.revision = info.revision
    board.updated = info.updated
  }

  async remove(board: Board) {
    const tx = this.db.transaction(['boards', 'scenes', 'settings'], 'readwrite')
    const boards = tx.objectStore('boards')
    const previous = await boards.get(board.id)
    if (previous && previous.revision !== board.revision) throw new Conflict()
    await boards.delete(board.id)
    await tx.objectStore('scenes').delete(board.id)
    const [next] = (await boards.getAll()).sort((a, b) => b.updated - a.updated)
    let id = next?.id
    if (!next) {
      const { scene, ...info } = newBoard('Untitled')
      await boards.add(info)
      await tx.objectStore('scenes').add(scene, info.id)
      id = info.id
    }
    await tx.objectStore('settings').put(id, 'current')
    await tx.done
    return this.open(id)
  }

  async library() {
    const items = await this.db.get('settings', 'library')
    return typeof items === 'string' ? [] : (items ?? starterLibrary())
  }

  setLibrary(items: LibraryItems) {
    return this.db.put('settings', items, 'library')
  }
}

export type Status = 'Saved locally' | 'Saving…' | 'Save failed' | 'Board changed'

// Serialize commits and coalesce rapid edits and camera changes. An edit arriving
// during an IndexedDB write must still be flushed before switching documents.
export class Session {
  private timer?: number
  private pending?: Promise<boolean>
  private dirty = false
  constructor(
    readonly board: Board,
    private db: Boards | null,
    private status: (s: Status) => void,
  ) {}

  update = (scene: Scene) => {
    this.board.scene = scene
    this.markDirty()
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(this.flush, 180)
  }

  private markDirty() {
    if (!this.dirty && this.db) {
      this.board.editId = uniqueId()
      this.status('Saving…')
    }
    this.dirty = true
  }

  preserve = () => {
    if (this.dirty || this.pending) this.db?.preserve(this.board)
  }

  rename(name: string) {
    this.board.name = name
    this.markDirty()
    return this.flush()
  }

  flush = (): Promise<boolean> => {
    window.clearTimeout(this.timer)
    this.timer = undefined
    if (this.pending) return this.pending
    if (!this.dirty || !this.db) return Promise.resolve(!this.dirty)
    this.pending = this.commit()
    return this.pending
  }

  private async commit() {
    try {
      // Updates during a write wait for their own debounce unless explicitly flushed.
      while (this.dirty && this.db && this.timer === undefined) {
        this.dirty = false
        await this.db.save(this.board)
      }
      if (!this.dirty) this.status('Saved locally')
      return true
    } catch (error) {
      this.dirty = true
      this.status(error instanceof Conflict ? 'Board changed' : 'Save failed')
      return false
    } finally {
      this.pending = undefined
    }
  }
}
