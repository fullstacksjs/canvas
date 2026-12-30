import { expect, test, type Page } from '@playwright/test'

import config from '../playwright.config'
test.use({
  launchOptions: { ...config.use?.launchOptions, args: ['--enable-experimental-web-platform-features'] },
})

async function call(page: Page, name: string, input: object = {}) {
  await page.waitForFunction(async (name) => {
    const context = (
      document as Document & {
        modelContext: { getTools(): Promise<{ name: string }[]> }
      }
    ).modelContext
    return (await context.getTools()).some((tool) => tool.name === name)
  }, name)
  return page.evaluate(
    async ({ name, input }) => {
      type Tool = { name: string }
      const context = (
        document as Document & {
          modelContext: {
            getTools(): Promise<Tool[]>
            executeTool(tool: Tool, input: object): Promise<string>
          }
        }
      ).modelContext
      const tool = (await context.getTools()).find((t) => t.name === name)
      if (!tool) throw new Error('Missing tool ' + name)
      return JSON.parse(await context.executeTool(tool, input))
    },
    { name, input },
  )
}

test('WebMCP creates, reads and edits local boards through the editor', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.title')).toBeVisible()
  test.skip(!(await page.evaluate(() => 'modelContext' in document)), 'Requires native WebMCP')
  const { activeId } = await call(page, 'list_boards')
  const created = await call(page, 'create_board', {
    name: 'Roadmap',
    elements: [
      { type: 'text', x: 10, y: 30, text: 'Start', fontFamily: 6, textAlign: 'center', groupIds: ['step'] },
      {
        type: 'arrow',
        x: 100,
        y: 45,
        points: [
          [0, 0],
          [80, 0],
        ],
      },
    ],
  })
  await expect(page.locator('.title')).toHaveText('Roadmap')
  expect((await call(page, 'read_board', { boardId: activeId })).name).toBe('Product launch')
  const board = await call(page, 'read_board')
  expect(board.id).toBe(created.id)
  expect(board.elements[0]).toMatchObject({ fontFamily: 6, textAlign: 'center', groupIds: ['step'] })
  const target = { boardId: board.id, revision: board.revision }
  const update = [{ id: board.elements[0].id, text: 'Finish' }]
  await expect(call(page, 'edit_board', { ...target, update, remove: ['missing'] })).rejects.toThrow()
  await expect(
    call(page, 'edit_board', { ...target, update, add: [{ type: 'line', x: 0, y: 0 }] }),
  ).rejects.toThrow()
  expect(await call(page, 'read_board')).toEqual(board)
  await call(page, 'edit_board', {
    ...target,
    update,
    remove: [board.elements[1].id],
    add: [{ type: 'rectangle', x: 200, y: 10, width: 100, height: 50 }],
  })
  await expect(page.locator('.surface text')).toHaveText('Finish')
  await expect(call(page, 'edit_board', { ...target, update })).rejects.toThrow()
  await page.keyboard.press('Control+z')
  expect((await call(page, 'read_board')).elements).toEqual(board.elements)
  await page.keyboard.press('Control+Shift+z')
  await call(page, 'open_board', { boardId: activeId })
  await page.reload()
  await expect(page.locator('.title')).toHaveText('Product launch')
  const saved = await call(page, 'read_board', { boardId: board.id })
  expect(saved.elements).toMatchObject([{ text: 'Finish' }, { type: 'rectangle' }])
})
