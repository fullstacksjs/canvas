import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Scene } from '../src/model'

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
  await drag(page, 380, 260, 550, 384)
}
async function drag(page: Page, x: number, y: number, toX: number, toY: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(toX, toY, { steps: 8 })
  await page.mouse.up()
}

async function chooseFile(page: Page, action: string, name: string, mimeType: string, buffer: Buffer) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button(page, action).click()])
  await picker.setFiles({ name, mimeType, buffer })
}

async function editableFile(page: Page, selection = false) {
  await button(page, 'Export').click()
  if (selection) await page.getByLabel('Selection only').check()
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Editable file').click()])
  return readFile(await file.path())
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

async function pasteText(page: Page, text: string) {
  await page.evaluate((value) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', value)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }))
  }, text)
}

test('Alt-drag moves a selected copy and undoes in one step', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await button(page, 'Solid fill').click()
  await page.keyboard.down('Alt')
  await page.mouse.click(450, 320)
  await drag(page, 450, 320, 750, 360)
  await page.keyboard.up('Alt')

  const elements = async () => (await saved(page)).elements
  await expect.poll(elements).toMatchObject([{ x: -260, y: -140 }, { x: 40, y: -100 }])
  const [original, copy] = await elements()
  expect(copy.id).not.toBe(original.id)
  await page.keyboard.press('Delete')
  await expect.poll(elements).toEqual([original])
  await button(page, 'Undo').click()
  await expect.poll(elements).toEqual([original, copy])
  await button(page, 'Undo').click()
  await expect.poll(elements).toEqual([original])
  await button(page, 'Redo').click()
  await expect.poll(elements).toEqual([original, copy])
})

test('pasting drawing source adds editable elements or an SVG image to the current board', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  const json = (await editableFile(page)).toString()
  const types = async () => (await saved(page)).elements.map((el) => el.type)
  await pasteText(page, '  ' + json)
  await expect.poll(types).toEqual(['rectangle', 'rectangle'])
  const [original, copy] = (await saved(page)).elements
  expect(copy.id).not.toBe(original.id)
  await button(page, 'Undo').click()
  await expect.poll(types).toEqual(['rectangle'])

  await pasteText(page, `<svg xmlns="http://www.w3.org/2000/svg">
    <!-- payload-start -->${Buffer.from(json).toString('base64')}<!-- payload-end -->
  </svg>`)
  await expect.poll(types).toEqual(['rectangle', 'rectangle'])
  await pasteText(page, '<?xml version="1.0"?><svg width="40" height="20"><rect width="40" height="20"/></svg>')
  await expect.poll(types).toEqual(['rectangle', 'rectangle', 'image'])
  const scene = await saved(page)
  expect(scene.elements[2]).toMatchObject({ width: 40, height: 20 })
  expect(scene.files[scene.elements[2].fileId!].mimeType).toBe('image/svg+xml')
})

test('unrecognized or malformed drawing source stays text', async ({ page }) => {
  await open(page)
  const texts = ['hello', '{"elements":[{}]}', '<svg><rect></svg>', '<div><svg/></div>']
  for (const text of texts) await pasteText(page, text)
  await expect.poll(async () => (await saved(page)).elements.map((el) => el.text)).toEqual(texts)
})

test('independent boards persist through rename, undo, redo, switching and deletion', async ({ page }) => {
  await open(page)
  await expect(page.locator('.title')).toHaveText('Untitled')
  expect((await saved(page)).elements).toEqual([])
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
  await expect(button(page, 'Zoom level')).toHaveText('110%')
  await expect.poll(async () => (await saved(page)).camera?.zoom).toBe(1.1)
  await page.reload()
  await expect(page.locator('.title')).toHaveText('My sketch')
  await expect(button(page, 'Zoom level')).toHaveText('110%')
  await blank(page)
  expect(await types()).toEqual([])
  await page.locator('.title').click()
  await button(page, 'My sketch').click()
  await expect(page.locator('.title')).toHaveText('My sketch')
  expect(await types()).toEqual(['rectangle'])
  await page.locator('.title').click()
  await button(page, 'Untitled').click()
  await expect(page.locator('.title')).toHaveText('Untitled')
  expect(await types()).toEqual([])
  await page.locator('.title').click()
  await button(page, 'Delete board').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.title')).toHaveText('My sketch')
  expect(await types()).toEqual(['rectangle'])
})

test('offline reload, drawing, image import and editable file round trip', async ({ page, context }) => {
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
  await expect(page.locator('.title')).toHaveText('Untitled')
  await stroke(page, 'Draw')
  await button(page, 'Text').click()
  await page.mouse.click(680, 365)
  await page.keyboard.type('Offline sketch')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  await chooseFile(page, 'Image', 'local.png', 'image/png', await readFile('public/icon-192.png'))
  await expect.poll(async () => Object.keys((await saved(page)).files).length).toBe(1)
  await page.reload()
  await expect(page.locator('.title')).toHaveText('Untitled')
  const content = await editableFile(page)
  expect(JSON.parse(content.toString()).elements).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'text', text: 'Offline sketch' }),
      expect.objectContaining({ type: 'freedraw' }),
      expect.objectContaining({ type: 'image' }),
    ]),
  )
  await button(page, 'Main menu').click()
  await chooseFile(page, 'Import file', 'Restored.excalidraw', 'application/json', content)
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
  await pasteText(page, await readFile('src/launch.excalidraw', 'utf8'))
  for (const [label, ext] of [
    ['PNG image', 'png'],
    ['SVG drawing', 'svg'],
  ]) {
    await button(page, 'Export').click()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByText(label).click()])
    expect(download.suggestedFilename()).toBe('Untitled.' + ext)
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

test('image exports support custom and transparent backgrounds without changing the board', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await button(page, 'Toggle dark mode').click()
  const color = page.getByLabel('Export background color')
  const background = page.getByLabel('Image background')
  for (const opaque of [true, false]) {
    for (const format of ['SVG drawing', 'PNG image']) {
      await button(page, 'Export').click()
      await background.setChecked(opaque)
      if (opaque && format === 'SVG drawing') await color.fill('#123456')
      const [file] = await Promise.all([page.waitForEvent('download'), button(page, format).click()])
      const data = await readFile(await file.path())
      if (format === 'SVG drawing') {
        expect(data.toString().includes('fill="#123456"')).toBe(opaque)
      } else {
        const pixel = await page.evaluate(async (url) => {
          const image = new Image()
          image.src = url
          await image.decode()
          const ctx = document.createElement('canvas').getContext('2d')!
          ctx.drawImage(image, 0, 0)
          return Array.from(ctx.getImageData(0, 0, 1, 1).data)
        }, 'data:image/png;base64,' + data.toString('base64'))
        expect(pixel).toEqual(opaque ? [18, 52, 86, 255] : [0, 0, 0, 0])
      }
    }
  }
  expect(JSON.parse((await editableFile(page)).toString()).appState.viewBackgroundColor).toBe('#ffffff')
  await button(page, 'Export').click()
  await background.check()
  await button(page, 'Use canvas background').click()
  await expect(color).toHaveValue('#ffffff')
})

test('stale tab cannot overwrite edits and can save a separate copy', async ({ page, context }) => {
  await open(page)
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
  expect((await saved(page)).elements).toEqual([])
  await button(page, 'Library').click()
  await expect(button(page, 'Insert library item').first()).toBeVisible()
  await button(page, 'Insert library item').first().click()
  await expect.poll(async () => (await saved(page)).elements.length).toBeGreaterThan(0)
  const inserted = (await saved(page)).elements
  await button(page, 'Main menu').click()
  await button(page, 'Clear canvas').click()
  await button(page, 'Clear').click()
  await expect.poll(async () => (await saved(page)).elements.length).toBe(0)
  await button(page, 'Undo').click()
  await expect.poll(async () => (await saved(page)).elements).toEqual(inserted)
  await button(page, 'Toggle dark mode').click()
  await expect(page.locator('.workspace')).toHaveClass(/dark/)
  await button(page, 'Toggle dot grid').click()
  await expect(page.locator('.workspace')).not.toHaveClass(/dotted/)
})

test('keyboard edits, selection export and deletion survive a quick reload', async ({ page }) => {
  await open(page)
  await stroke(page, 'Ellipse')
  await page.keyboard.press('Control+d')
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  const content = JSON.parse((await editableFile(page, true)).toString())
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

test('move, resize, rotate and erase are separate undo steps', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  const rect = async () => (await saved(page)).elements[0]
  await button(page, 'Set color to Amber').click()
  await button(page, 'Solid fill').click()
  await expect.poll(async () => (await rect()).backgroundColor).toBe('#ffec99')
  await drag(page, 450, 320, 530, 360)
  await expect.poll(rect).toMatchObject({ x: -180, y: -100 })
  const grip = await page.locator('[data-handle="se"]').boundingBox()
  await drag(page, grip!.x + 4, grip!.y + 4, grip!.x + 54, grip!.y + 24)
  await expect.poll(async () => (await rect()).width).toBe(220)
  const rotate = await page.locator('[data-handle="rotate"]').boundingBox()
  await drag(page, rotate!.x + 5, rotate!.y + 5, 740, 372)
  await expect.poll(async () => (await rect()).angle).toBeCloseTo(Math.PI / 2, 1)
  await button(page, 'Eraser').click()
  await page.mouse.click(570, 372)
  await expect.poll(async () => (await saved(page)).elements.length).toBe(0)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await rect()).angle).toBeCloseTo(Math.PI / 2, 1)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await rect()).angle).toBe(0)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await rect()).width).toBe(170)
})

test('scrolling saves the final camera only after scrolling stops', async ({ page }) => {
  await open(page)
  const initial = (await saved(page)).camera
  await page.clock.install()
  await page.clock.pauseAt(new Date(Date.now() + 1000))
  for (let i = 0; i < 5; i++) {
    await page.locator('.surface').dispatchEvent('wheel', { deltaY: 20 })
    await page.clock.runFor(100)
  }
  expect((await saved(page)).camera).toEqual(initial)
  await page.clock.runFor(200)
  await expect.poll(async () => (await saved(page)).camera).toEqual({ x: 0, y: 100, zoom: 1 })
})

test('camera transforms, reverse arrows and marquee selection survive a reload', async ({ page }) => {
  await open(page)
  await page.keyboard.down('Space')
  await drag(page, 500, 300, 600, 350)
  await page.keyboard.up('Space')
  await expect.poll(async () => (await saved(page)).camera).toEqual({ x: -100, y: -50, zoom: 1 })
  await button(page, 'Zoom level').click()
  await button(page, '200%').click()
  await button(page, 'Arrow').click()
  await drag(page, 740, 550, 540, 350)
  await expect
    .poll(async () => (await saved(page)).elements[0])
    .toMatchObject({
      type: 'arrow',
      x: -50,
      y: 25,
      points: [
        [0, 0],
        [-100, -100],
      ],
      endArrowhead: 'arrow',
    })
  await stroke(page, 'Ellipse')
  await page.reload()
  await expect(button(page, 'Zoom level')).toHaveText('200%')
  await drag(page, 320, 200, 810, 610)
  await button(page, 'Group').click()
  await expect(button(page, 'Ungroup')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.click(450, 320)
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await saved(page)).elements.length).toBe(0)
})

test('multiline text can be edited in place, searched and restored', async ({ page }) => {
  await open(page)
  await page.keyboard.press('t')
  await page.mouse.click(500, 340)
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await saved(page)).elements[0]?.text).toBe('First\nSecond')
  await page.mouse.dblclick(510, 350)
  await page.getByLabel('Edit text').fill('Revised')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await saved(page)).elements.map((el) => el.text)).toEqual(['Revised'])
  await page.keyboard.press('Control+f')
  await page.getByLabel('Search text').fill('rev')
  await button(page, 'Revised').click()
  await button(page, 'Undo').click()
  await expect.poll(async () => (await saved(page)).elements[0].text).toBe('First\nSecond')
})

test('library stores a reusable selection and inserts independent copies', async ({ page }) => {
  await open(page)
  await stroke(page, 'Diamond')
  await button(page, 'Add to library').click()
  await expect(button(page, 'Insert library item').first()).toBeVisible()
  await page.reload()
  await button(page, 'Library').click()
  await button(page, 'Insert library item').first().click()
  await expect
    .poll(async () => (await saved(page)).elements.map((el) => el.type))
    .toEqual(['diamond', 'diamond'])
  const [original, copy] = (await saved(page)).elements
  expect(original.id).not.toBe(copy.id)
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await saved(page)).elements.map((el) => el.id)).toEqual([original.id])
})

test('frames carry their contents and straight arrows have draggable endpoints', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await page.keyboard.press('f')
  await drag(page, 320, 210, 630, 435)
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  const [box, frame] = (await saved(page)).elements
  expect(box.frameId).toBe(frame.id)
  await page.keyboard.press('Escape')
  await drag(page, 320, 300, 420, 340)
  await expect
    .poll(async () => (await saved(page)).elements.map((el) => el.x))
    .toEqual([box.x + 100, frame.x + 100])
  await button(page, 'Arrow').click()
  await drag(page, 750, 300, 950, 300)
  await drag(page, 950, 300, 950, 400)
  await expect
    .poll(async () => (await saved(page)).elements[2]?.points)
    .toEqual([
      [0, 0],
      [200, 100],
    ])
})

test('arrows keep three controls while bending and moving endpoints', async ({ page }) => {
  await open(page)
  await button(page, 'Arrow').click()
  await drag(page, 750, 300, 950, 400)
  const handles = page.locator('[data-handle]')
  await expect(handles).toHaveCount(3)
  await drag(page, 850, 350, 850, 450)
  await expect.poll(async () => (await saved(page)).elements[0]?.points).toEqual([
    [0, 0],
    [100, 150],
    [200, 100],
  ])
  await drag(page, 850, 450, 870, 470)
  await drag(page, 750, 300, 700, 300)
  await drag(page, 950, 400, 980, 400)
  await expect(handles).toHaveCount(3)
  await expect.poll(async () => (await saved(page)).elements[0]?.points).toEqual([
    [0, 0],
    [170, 170],
    [280, 100],
  ])
})

test('pinching zooms around the midpoint without committing a partial stroke', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await button(page, 'Draw').click()
  const client = await context.newCDPSession(page)
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', xs: number[]) => {
    await client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ x, y: 422, id })),
    })
  }
  await touch('touchStart', [145])
  await touch('touchStart', [145, 245])
  await touch('touchMove', [95, 295])
  await touch('touchEnd', [])
  await expect(button(page, 'Zoom level')).toHaveText('200%')
  await expect.poll(async () => (await saved(page)).camera?.zoom).toBe(2)
  expect((await saved(page)).elements).toEqual([])
  await touch('touchStart', [100])
  await touch('touchMove', [220])
  await touch('touchEnd', [])
  await expect.poll(async () => (await saved(page)).elements[0]?.type).toBe('freedraw')
})

test('invalid file fails without replacing the open board', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await expect.poll(async () => (await saved(page)).elements.length).toBe(1)
  const before = await saved(page)
  await button(page, 'Main menu').click()
  await chooseFile(
    page,
    'Import file',
    'broken.excalidraw',
    'application/json',
    Buffer.from(
      JSON.stringify({
        elements: [{ id: 'a', type: 'line', x: 0, y: 0, width: 1, height: 1, points: 'invalid' }],
      }),
    ),
  )
  await expect(page.locator('.toast')).toContainText('Could not read')
  await expect(page.locator('.title')).toHaveText('Untitled')
  expect(await saved(page)).toEqual(before)
})

test('arrow attachment area tracks the active endpoint and clears after release or cancel', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await button(page, 'Arrow').click()
  const area = page.locator('[data-binding-target]')
  await page.mouse.move(560, 320)
  await expect(area).toBeVisible()
  await expect(area).toHaveAttribute('rx', '16')
  await page.mouse.move(800, 320)
  await expect(area).toHaveCount(0)
  await page.mouse.down()
  await page.mouse.move(561, 320)
  await expect(area).toHaveCount(0)
  await page.mouse.move(560, 320)
  await expect(area).toBeVisible()
  await page.mouse.move(539, 320)
  await expect(area).toHaveCount(0)
  await page.mouse.move(545, 320)
  await expect(area).toBeVisible()
  await page.mouse.up()
  await expect(area).toHaveCount(0)
  await page.mouse.down()
  await page.mouse.move(555, 320)
  await expect(area).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(area).toHaveCount(0)
  await page.mouse.up()
})

test('diamond attachment preview keeps its screen radius at double zoom', async ({ page }) => {
  await open(page)
  await button(page, 'Diamond').click()
  await drag(page, 480, 360, 640, 440)
  await button(page, 'Zoom level').click()
  await button(page, '200%').click()
  await button(page, 'Arrow').click()
  const area = page.locator('path[data-binding-target]')
  await page.mouse.move(649, 400)
  await expect(area).toBeVisible()
  await expect(area).toHaveAttribute('d', /C/)
  expect((await area.boundingBox())?.width).toBeCloseTo(340)
  await page.mouse.move(651, 400)
  await expect(area).toHaveCount(0)
})

test('a connector follows its target and detaches when the target is removed', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await button(page, 'Arrow').click()
  await drag(page, 800, 320, 555, 320)
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  const [rect, arrow] = (await saved(page)).elements
  expect(arrow.endBinding?.elementId).toBe(rect.id)
  await drag(page, 450, 310, 500, 330)
  await expect
    .poll(async () => (await saved(page)).elements[1].points)
    .toEqual([
      [0, 0],
      [-195, 20],
    ])
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await saved(page)).elements[0].endBinding).toBeNull()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await saved(page)).elements[1]?.endBinding?.elementId).toBe(rect.id)
})

test('selection export includes only the images in use and preserves the background', async ({ page }) => {
  await open(page)
  await button(page, 'Main menu').click()
  await button(page, 'Set background to #fff9ed').click()
  await chooseFile(page, 'Image', 'local.png', 'image/png', await readFile('public/icon-192.png'))
  await expect.poll(async () => (await saved(page)).elements.length).toBe(1)
  await stroke(page, 'Rectangle')
  const selection = JSON.parse((await editableFile(page, true)).toString())
  expect(selection.files).toEqual({})
  expect(selection.appState.viewBackgroundColor).toBe('#fff9ed')
  await button(page, 'Undo').click()
  await expect.poll(async () => (await saved(page)).elements.length).toBe(1)
  expect(Object.keys((await saved(page)).files)).toHaveLength(1)
})

test('cancelled gestures leave the drawing and undo history intact', async ({ page }) => {
  await open(page)
  await stroke(page, 'Diamond')
  await button(page, 'Eraser').click()
  await page.mouse.move(465, 322)
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await button(page, 'Zoom in').click()
  await page.mouse.click(448, 314)
  await expect(button(page, 'Delete selection')).toBeVisible()
  await button(page, 'Undo').click()
  await expect.poll(async () => (await saved(page)).elements).toEqual([])
})

test('move guides preview edges and centers and respect object snapping', async ({ page }) => {
  await open(page)
  await stroke(page, 'Rectangle')
  await button(page, 'Rectangle').click()
  await drag(page, 700, 500, 780, 560)
  const guides = page.locator('[data-guide]')
  const position = async () => {
    const [target, moved] = (await saved(page)).elements
    return [moved.x + moved.width - target.x, moved.y + moved.height / 2 - target.y - target.height / 2]
  }
  await expect.poll(async () => (await saved(page)).elements.length).toBe(2)
  await page.mouse.move(740, 530)
  await page.mouse.down()
  await page.mouse.move(343, 324)
  await expect(guides).toHaveCount(2)
  await expect(guides.first()).toHaveAttribute('stroke-dasharray', '4 3')
  await page.mouse.up()
  await expect(guides).toHaveCount(0)
  await expect.poll(position).toEqual([3, 2])

  await button(page, 'More tools').click()
  await expect(page.locator('.more-tools')).toBeVisible()
  await expect(page.locator('.more-tools')).not.toContainText('Snap to objects')
  await button(page, 'More tools').click()
  const snap = page.locator('.settings').getByRole('button', { name: 'Snap to objects' })
  await snap.click()
  await expect(snap).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(343, 324)
  await page.mouse.down()
  await page.mouse.move(600, 450)
  await expect(guides).toHaveCount(0)
  await page.mouse.move(336, 319)
  await expect(guides).toHaveCount(2)
  await expect(guides.first()).toHaveAttribute('stroke-dasharray', 'none')
  await page.mouse.up()
  await expect(guides).toHaveCount(0)
  await expect.poll(position).toEqual([0, 0])

  await page.mouse.move(340, 322)
  await page.mouse.down()
  await page.mouse.move(466, 450)
  await expect(guides).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(guides).toHaveCount(0)
  expect(await position()).toEqual([0, 0])

  const toggle = button(page, 'Toggle smart guides')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await page.mouse.move(340, 322)
  await page.mouse.down()
  await page.mouse.move(466, 450)
  await expect(guides).toHaveCount(0)
  await page.mouse.up()
  await expect.poll(position).toEqual([125, 128])
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
})

test('multi-selection aligns edges and centers and distributes unequal shapes in one undo step', async ({ page }) => {
  await open(page)
  await page.keyboard.press('r')
  await drag(page, 380, 200, 460, 260)
  await expect(button(page, 'Align left')).toHaveCount(0)
  await page.keyboard.press('r')
  await drag(page, 540, 320, 580, 360)
  await page.keyboard.press('r')
  await drag(page, 840, 550, 940, 630)
  const positions = async (axis: 'x' | 'y') => (await saved(page)).elements.map((el) => el[axis])
  for (const [shortcut, axis, expected] of [
    ['Alt+a', 'x', [-260, -260, -260]],
    ['Alt+h', 'x', [-20, 0, -30]],
    ['Alt+d', 'x', [220, 260, 200]],
    ['Alt+w', 'y', [-200, -200, -200]],
    ['Alt+v', 'y', [-15, -5, -25]],
    ['Alt+s', 'y', [170, 190, 150]],
    ['Control+Alt+h', 'x', [-260, -10, 200]],
    ['Control+Alt+v', 'y', [-200, -15, 150]],
  ] as const) {
    await page.keyboard.press('Control+a')
    await page.keyboard.press(shortcut)
    await expect.poll(() => positions(axis)).toEqual(expected)
    await page.keyboard.press('Control+z')
    await expect.poll(() => positions(axis)).toEqual(axis === 'x' ? [-260, -100, 200] : [-200, -80, 150])
  }
  await drag(page, 330, 160, 620, 400)
  await button(page, 'Group').click()
  await expect(button(page, 'Align right')).toHaveCount(0)
  await page.keyboard.press('Control+a')
  await expect(button(page, 'Distribute horizontal spacing')).toHaveCount(0)
  await button(page, 'Align right').click()
  await expect.poll(() => positions('x')).toEqual([100, 260, 200])
})

test('stroke style icons preserve gaps between dashes and dots', async ({ page }) => {
  await open(page)
  await button(page, 'Rectangle').click()
  for (const style of ['solid', 'dashed', 'dotted']) {
    const sample = button(page, style).locator('i')
    await expect(sample).toBeVisible()
    await expect(sample).toHaveCSS('border-top-style', style)
    if (style !== 'solid') await expect(sample).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  }
})

test('one color pairs stroke and background while fill style stays independent', async ({ page }) => {
  await open(page)
  await button(page, 'Rectangle').click()
  const hatch = button(page, 'Hachure fill')
  await expect(page.locator('.properties .swatches')).toHaveCount(1)
  await button(page, 'Set color to Amber').click()
  await expect(button(page, 'No fill')).toHaveAttribute('aria-pressed', 'true')
  await hatch.click()
  await drag(page, 380, 260, 550, 384)
  const pattern = page.locator('g[data-id] pattern path')
  await expect(pattern).toHaveAttribute('stroke', '#ffec99')
  await expect(pattern).toHaveAttribute('stroke-width', '1')
  await expect(hatch).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Cross-hatch fill').click()
  await expect(pattern).toHaveAttribute('d', /H/)
  await expect.poll(async () => (await saved(page)).elements[0].fillStyle).toBe('cross-hatch')
  await button(page, 'Solid fill').click()
  await expect(pattern).toHaveCount(0)
  await button(page, 'Set color to Blue').click()
  const shape = async () => (await saved(page)).elements[0]
  await expect.poll(shape).toMatchObject({
    strokeColor: '#1966bd', backgroundColor: '#b7dcff', fillStyle: 'solid',
  })
  await button(page, 'No fill').click()
  await expect.poll(shape).toMatchObject({ strokeColor: '#1966bd', backgroundColor: 'transparent' })
  await expect(hatch).toBeVisible()
})
