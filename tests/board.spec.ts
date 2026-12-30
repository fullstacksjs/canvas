import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Scene } from '../src/boards'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function open(page: Page) {
  await page.goto('/')
  await expect(page.locator('.status')).toHaveText('Saved locally')
}
async function blank(page: Page) {
  await button(page, 'Main menu').click()
  await button(page, 'New board').click()
  await expect(page.locator('.title')).toHaveText('Untitled')
}
async function stroke(page: Page, tool: string) {
  await button(page, tool).click()
  await page.mouse.move(380, 260)
  await page.mouse.down()
  await page.mouse.move(550, 384, { steps: 8 })
  await page.mouse.up()
}
async function saved(page: Page): Promise<Scene> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('sketchboard')
      request.onsuccess = () => resolve(request.result)
    })
    const get = (store: string, key: string) =>
      new Promise<any>((resolve) => {
        const request = db.transaction(store).objectStore(store).get(key)
        request.onsuccess = () => resolve(request.result)
      })
    const scene = await get('scenes', await get('settings', 'current'))
    db.close()
    return scene
  })
}

test('independent boards persist through rename, undo, redo, switching and deletion', async ({ page }) => {
  await open(page)
  await blank(page)
  await page.locator('.title').click()
  await button(page, 'Rename').click()
  await page.getByRole('textbox', { name: 'Board name' }).fill('My sketch')
  await button(page, 'Save').click()
  await expect(page.locator('.title')).toHaveText('My sketch')
  await expect(page).toHaveTitle('My sketch · Canvas')
  await stroke(page, 'Rectangle')
  const types = async () => (await saved(page)).elements.map((el) => el.type)
  await expect.poll(types).toEqual(['rectangle'])
  await button(page, 'Undo').click()
  await expect.poll(types).toEqual([])
  await button(page, 'Redo').click()
  await expect.poll(types).toEqual(['rectangle'])
  await button(page, 'Zoom in').click()
  await expect(page.locator('.percentage')).toHaveText('110%')
  await expect.poll(async () => (await saved(page)).camera?.zoom).toBe(1.1)
  await page.reload()
  await expect(page.locator('.title')).toHaveText('My sketch')
  await expect(page.locator('.percentage')).toHaveText('110%')
  await page.locator('.title').click()
  await button(page, 'Product launch').click()
  await expect(page.locator('.title')).toHaveText('Product launch')
  expect((await saved(page)).elements.length).toBeGreaterThan(30)
  await page.locator('.title').click()
  await button(page, 'Delete board').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.title')).toHaveText('My sketch')
  expect(await types()).toEqual(['rectangle'])
})

test('offline reload, drawing, image import and editable file round trip', async ({ page, context }) => {
  // Playwright can operate the browser's file input, not the native OS picker.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showOpenFilePicker')
  })
  const remote: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4174/')) remote.push(r.url())
  })
  await open(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.title')).toHaveText('Product launch')
  await blank(page)
  await stroke(page, 'Draw')
  await button(page, 'Text').click()
  await page.mouse.click(680, 365)
  await page.keyboard.type('Offline sketch')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  const [file] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Image').click()])
  await file.setFiles({
    name: 'local.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 300, y: 200, width: 300, height: 240 } }),
  })
  await expect.poll(async () => Object.keys((await saved(page)).files).length).toBe(1)
  await page.reload()
  await expect(page.locator('.title')).toHaveText('Untitled')
  await button(page, 'Export').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText('Editable file').click(),
  ])
  const content = await readFile(await download.path())
  expect(JSON.parse(content.toString()).elements).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'text', text: 'Offline sketch' }),
      expect.objectContaining({ type: 'freedraw' }),
      expect.objectContaining({ type: 'image' }),
    ]),
  )
  await page.locator('input[accept^=".excalidraw,"]').setInputFiles({
    name: 'Restored.excalidraw',
    mimeType: 'application/json',
    buffer: content,
  })
  await expect(page.locator('.title')).toHaveText('Restored')
  expect(Object.keys((await saved(page)).files)).toHaveLength(1)
  expect(remote).toEqual([])
})

test('offline SVG and PNG exports contain the drawing', async ({ page, context }) => {
  await open(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  for (const [label, ext] of [
    ['PNG image', 'png'],
    ['SVG drawing', 'svg'],
  ]) {
    await button(page, 'Export').click()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByText(label).click()])
    expect(download.suggestedFilename()).toBe('Product launch.' + ext)
    const data = await readFile(await download.path())
    if (ext === 'svg') {
      expect(data.toString()).toContain('Product launch')
      expect(data.toString()).toContain('data:font')
    } else {
      expect(data.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
      expect(data.length).toBeGreaterThan(10000)
    }
  }
})

test('stale tab cannot overwrite edits and can save a separate copy', async ({ page, context }) => {
  await open(page)
  await blank(page)
  const other = await context.newPage()
  await open(other)
  await stroke(page, 'Ellipse')
  await expect.poll(async () => (await saved(page)).elements[0]?.type).toBe('ellipse')
  await stroke(other, 'Diamond')
  await expect(other.locator('.status')).toHaveText('Board changed')
  expect((await saved(page)).elements[0].type).toBe('ellipse')
  await button(other, 'Save a copy').click()
  await expect(other.locator('.title')).toHaveText('Untitled (copy)')
  expect((await saved(other)).elements[0].type).toBe('diamond')
})

test('mobile layout, library, clear and undo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await button(page, 'Library').click()
  await expect(page.locator('.library-unit__dragger').first()).toBeVisible()
  await page.locator('.sidebar__close').click()
  await button(page, 'Main menu').click()
  await button(page, 'Clear canvas').click()
  await button(page, 'Clear').click()
  await expect.poll(async () => (await saved(page)).elements.length).toBe(0)
  await button(page, 'Undo').click()
  await expect.poll(async () => (await saved(page)).elements.length).toBeGreaterThan(30)
  await button(page, 'Toggle dark mode').click()
  await expect(page.locator('.workspace')).toHaveClass(/dark/)
  await button(page, 'Toggle dot grid').click()
  await expect(page.locator('.workspace')).not.toHaveClass(/dotted/)
})

test('keyboard edits, selection export and deletion survive a quick reload', async ({ page }) => {
  await open(page)
  await blank(page)
  await stroke(page, 'Ellipse')
  await page.keyboard.press('Control+d')
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  await button(page, 'Export').click()
  await page.getByLabel('Selection only').check()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Editable file').click()])
  const content = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(content.elements).toHaveLength(1)
  await page.keyboard.press('Delete')
  await page.reload()
  await expect(page.locator('.status')).toHaveText('Saved locally')
  expect((await saved(page)).elements).toHaveLength(1)
})

test('fallback editor offers an export if browser storage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined })
  })
  await page.goto('/')
  await expect(page.locator('.status')).toHaveText('Save failed')
  await stroke(page, 'Diamond')
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Export file').click()])
  const content = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(content.elements[0].type).toBe('diamond')
})
