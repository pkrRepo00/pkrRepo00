import { test, expect, type Page } from '@playwright/test'
import { checkAccessibility } from './accessibility'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const card = (p: Page, i = 0) => p.getByRole('article').nth(i)
const key = 'prompt-arch-library-v1'

test('create, copy with variables, rename, favorite, duplicate and delete', async ({ page: p }) => {
  await p.goto('/')
  await button(p, 'New prompt').click()
  await p.getByLabel('Title', { exact: true }).fill('Quick outline')
  await p.getByPlaceholder('Write your prompt', { exact: false }).fill('Summarize {{topic}}')
  await p.getByLabel('Tags', { exact: true }).fill('one, two')
  await p
    .getByRole('combobox', { name: 'Collection', exact: true })
    .selectOption({ label: '+ New collection' })
  await p.getByLabel('New collection name').fill('Projects')
  await button(p, 'Save prompt').click()
  await expect(card(p)).toContainText('Quick outline')
  await p.reload()
  await button(p, 'Quick outline').click()
  await p.getByLabel('topic', { exact: true }).fill('the weather')
  await p.getByRole('dialog').getByRole('button', { name: 'Copy prompt' }).click()
  await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toBe('Summarize the weather')
  await button(p, 'Edit').click()
  await p.getByLabel('Title', { exact: true }).fill('Outline')
  await button(p, 'Save changes').click()
  await button(p, 'Favorite Outline').click()
  await p.getByRole('button', { name: /Favorites/ }).click()
  await expect(card(p)).toContainText('Outline')
  await button(p, 'Actions for Outline').click()
  await button(p, 'Duplicate').click()
  await button(p, 'Save prompt').click()
  await expect(card(p)).toContainText('Outline (copy)')
  await button(p, 'Actions for Outline (copy)').click()
  await button(p, 'Delete').click()
  await button(p, 'Delete prompt').click()
  await expect(button(p, 'Outline (copy)')).toHaveCount(0)
  await p.getByRole('button', { name: /Projects/ }).click()
  await button(p, 'Manage collection').click()
  await button(p, 'Rename').click()
  await p.getByLabel('Collection name').fill('Plans')
  await button(p, 'Save changes').click()
  await expect(p.getByRole('heading', { level: 1 })).toHaveText('Plans')
  await button(p, 'Manage collection').click()
  await button(p, 'Delete collection').click()
  await button(p, 'Delete collection').click()
  await p.getByRole('button', { name: /Uncategorized/ }).click()
  await expect(card(p)).toContainText('Outline')
})
test('search, sort and filters work with both views and quick copy', async ({ page: p }) => {
  await p.goto('/')
  await button(p, 'Video').click()
  await expect(p.getByRole('article')).toHaveCount(2)
  await button(p, 'List view').click()
  await p.keyboard.press('Control+k')
  await p.keyboard.type('Mars')
  await expect(p.getByRole('article')).toHaveCount(1)
  await card(p).getByRole('button', { name: 'Copy prompt' }).click()
  await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toContain('Frame rate: 24 fps')
  await button(p, 'Clear search').click()
  await button(p, 'All').click()
  await button(p, 'Sort prompts, Last edited').click()
  await button(p, 'Title A–Z').click()
  await expect(card(p)).toContainText('Atmospheric Storyteller')
  await button(p, 'More prompt types').click()
  await button(p, 'Audio').click()
  await expect(card(p)).toContainText('Deep Focus')
  await p.reload()
  await expect(button(p, 'List view')).toHaveAttribute('aria-pressed', 'true')
})
test('editing a legacy library preserves data and an uploaded preview after reload', async ({ page: p }) => {
  await p.goto('/')
  await p.evaluate(
    (k) =>
      localStorage.setItem(
        k,
        JSON.stringify([{ id: 'abc', title: 'Legacy', content: 'Old prompt', promptType: 'Image' }]),
      ),
    key,
  )
  await p.reload()
  await expect(p.getByRole('article')).toHaveCount(1)
  await button(p, 'Actions for Legacy').click()
  await button(p, 'Edit').click()
  await p.getByText('Cover image or video').click()
  await p.locator('input[type=file]').setInputFiles('public/covers/leaf.webp')
  await button(p, 'Save changes').click()
  await expect(card(p).locator('img')).toHaveAttribute('src', /^blob:/)
  await p.reload()
  await expect(card(p).locator('img')).toHaveAttribute('src', /^blob:/)
  await button(p, 'Import & export').click()
  await p.getByLabel('Include uploaded previews').check()
  const wait = p.waitForEvent('download')
  await button(p, 'Export JSON').click()
  const archive = await wait
  await button(p, 'Close').click()
  await button(p, 'Actions for Legacy').click()
  await button(p, 'Delete').click()
  await button(p, 'Delete prompt').click()
  await button(p, 'Import & export').click()
  const stream = await archive.createReadStream()
  const chunks = []
  for await (const data of stream) chunks.push(data)
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.concat(chunks) })
  await expect(p.getByRole('dialog')).toContainText('1 preview')
  await button(p, 'Import').click()
  await expect(card(p).locator('img')).toHaveAttribute('src', /^blob:/)
  await button(p, 'Legacy').click()
  await button(p, 'Edit').click()
  await button(p, 'Remove').click()
  await button(p, 'Save changes').click()
  await expect(card(p).locator('img')).toHaveCount(0)
})
test('new templates, discard confirmation and full storage errors', async ({ page: p }) => {
  await p.goto('/')
  await p.waitForSelector('article')
  await p.keyboard.press('n')
  await p
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Prompt type', exact: true })
    .selectOption('Image')
  await p.getByLabel('Start from a template').selectOption('photo')
  await expect(p.getByPlaceholder('Write your prompt')).toHaveValue(/{{subject}}/)
  await p.getByLabel('Title', { exact: true }).fill('Photo')
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Quota', 'QuotaExceededError')
    }
  })
  await button(p, 'Save prompt').click()
  await expect(p.getByRole('alert')).toContainText('Could not save')
  await button(p, 'Cancel').click()
  await button(p, 'Keep editing').click()
  await expect(p.getByLabel('Title', { exact: true })).toHaveValue('Photo')
  await p.keyboard.press('Escape')
  await button(p, 'Discard').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
})
test('import review and JSON download', async ({ page: p }) => {
  await p.goto('/')
  await button(p, 'Import & export').click()
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'Brief.md', buffer: Buffer.from('Outline a project'), mimeType: 'text/markdown' })
  await expect(p.getByRole('dialog')).toContainText('1 prompt ready')
  await button(p, 'Import').click()
  await expect(button(p, 'Brief')).toBeVisible()
  await button(p, 'Import & export').click()
  const event = p.waitForEvent('download')
  await button(p, 'Export JSON').click()
  const download = await event
  const stream = await download.createReadStream()
  let text = ''
  for await (const chunk of stream) text += chunk
  expect(JSON.parse(text).prompts).toHaveLength(13)
})
test('mobile navigation and controls fit the viewport', async ({ page: p }) => {
  await p.goto('/')
  for (const width of [320, 375, 390, 540, 660, 768, 860, 1000, 1200, 1440]) {
    await p.setViewportSize({ width, height: 812 })
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await button(p, 'More prompt types').click()
    const box = await button(p, 'Audio').boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    await p.keyboard.press('Escape')
  }
  await p.setViewportSize({ width: 390, height: 812 })
  await button(p, 'Open search').click()
  await p.getByRole('searchbox').fill('perfume')
  await expect(p.getByRole('article')).toHaveCount(1)
  await button(p, 'Toggle navigation').click()
  await p.getByRole('button', { name: /Research/ }).click()
  await expect(card(p)).toContainText('Research Synthesizer')
  await button(p, 'New prompt').click()
  await expect(p.getByRole('combobox', { name: 'Collection', exact: true })).toHaveValue('Research')
})
test('mobile dialog titles wrap without horizontal scrollbars and keep vertical scrolling', async ({
  page: p,
}) => {
  const title = ('Long title — ' + 'unbroken'.repeat(20)).slice(0, 120)
  await p.setViewportSize({ width: 320, height: 540 })
  await p.addInitScript(
    ({ key, title }) =>
      localStorage.setItem(
        key,
        JSON.stringify({ prompts: [{ title, content: 'Local fixture' }], categories: [] }),
      ),
    { key, title },
  )
  await p.goto('/')
  await button(p, title).click()
  const heading = p.getByRole('dialog').getByRole('heading', { name: title })
  const dimensions = await heading.evaluate((el) => ({
    overflowX: getComputedStyle(el).overflowX,
    scrollbarWidth: getComputedStyle(el).scrollbarWidth,
    scrollbarColor: getComputedStyle(el).scrollbarColor,
    width: el.clientWidth,
    scrollWidth: el.scrollWidth,
    height: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }))
  expect(dimensions.overflowX).toBe('hidden')
  expect(dimensions.scrollbarWidth).toBe('thin')
  expect(dimensions.scrollbarColor).not.toBe('auto')
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width)
  expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.height)
  await heading.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  expect(await heading.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(p.getByRole('dialog').getByRole('button', { name: 'Copy prompt' })).toBeVisible()
  await button(p, 'Close dialog').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
})

test('touch dialogs hide persistent grey scrollbars without disabling scroll', async ({ browser }) => {
  const p = await browser.newPage({ viewport: { width: 360, height: 540 }, isMobile: true, hasTouch: true })
  await p.goto('/')
  await button(p, 'New prompt').click()
  const body = p.getByRole('dialog').locator('.scrollable')
  expect(await body.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none')
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await body.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(p.getByRole('dialog').getByRole('button', { name: 'Save prompt' })).toBeVisible()
  await p.close()
})

test('production CSP, no external library requests and accessible controls', async ({ page: p }) => {
  const remote: string[] = []
  const errors: string[] = []
  p.on('request', (r) => {
    if (r.url().startsWith('https:')) remote.push(r.url())
  })
  p.on('pageerror', (e) => errors.push(e.message))
  const response = await p.goto('/')
  expect(response!.headers()['content-security-policy']).toContain("script-src 'self'")
  const headers = response!.headers()
  expect(headers['cross-origin-opener-policy']).toBe('same-origin')
  expect(headers['cross-origin-resource-policy']).toBe('same-origin')
  expect(headers['content-security-policy']).toContain("form-action 'none'")
  const policy = await p.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(policy).toMatch(/^connect-src 'self' https:\/\/[a-z0-9-]+\.supabase\.co;/)
  expect(policy).not.toContain('*')
  await p.waitForSelector('article')
  for (const next of ['Use light theme', 'New prompt', null]) {
    const transitions = await p
      .locator('button[aria-current="page"]')
      .first()
      .evaluate((el) => getComputedStyle(el).transitionProperty.split(', '))
    expect(
      transitions.filter((prop) => ['color', 'background', 'background-color', 'all'].includes(prop)),
    ).toEqual([])
    await checkAccessibility(p)
    if (next) await button(p, next).click()
  }
  expect(remote).toEqual([])
  expect(errors).toEqual([])
})
test('corrupt libraries are kept for recovery and never get replaced with examples', async ({ page: p }) => {
  await p.goto('/')
  await p.evaluate((k) => localStorage.setItem(k, 'invalid'), key)
  await p.reload()
  await expect(button(p, 'Download original data')).toBeVisible()
  await expect(p.getByRole('article')).toHaveCount(0)
  await button(p, 'New prompt').click()
  await p.getByLabel('Title', { exact: true }).fill('Pending')
  await p.getByPlaceholder('Write your prompt').fill('Keep this open.')
  await button(p, 'Save prompt').click()
  await expect(p.getByRole('dialog')).toContainText('preserved')
  expect(await p.evaluate((k) => localStorage.getItem(k), key)).toBe('invalid')
})

test('unsaved edits guard navigation and only an explicit discard clears a draft', async ({ page: p }) => {
  const guarded = () =>
    p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  await p.goto('/')
  await button(p, 'New prompt').click()
  const title = p.getByLabel('Title', { exact: true })
  await expect(title).toBeVisible()
  expect(await guarded()).toBe(false)
  await title.fill('Keep this')
  await expect.poll(guarded).toBe(true)
  await p.keyboard.press('Escape')
  await expect(button(p, 'Discard')).toBeVisible()
  await p.keyboard.press('Escape')
  await button(p, 'Close dialog').click()
  await expect(title).toHaveValue('Keep this')
  await button(p, 'Discard').click()
  await expect.poll(guarded).toBe(false)
})

test('prompt editor only shows generation and media controls for visual prompts', async ({ page: p }) => {
  await p.setViewportSize({ width: 393, height: 851 })
  await p.goto('/')
  await button(p, 'New prompt').click()
  const dialog = p.getByRole('dialog')
  const type = dialog.getByRole('combobox', { name: 'Prompt type', exact: true })
  const visualOptions = [
    'Model & generation settings',
    'Cover image or video',
    'Aspect ratio',
    'Negative prompt',
  ]
  for (const kind of ['Text', 'Code', 'Audio', 'Workflow', 'Research']) {
    await type.selectOption(kind)
    for (const option of visualOptions) await expect(dialog.getByText(option, { exact: true })).toHaveCount(0)
    await expect(dialog.getByLabel('Model / tool')).toBeVisible()
    await expect(dialog.getByLabel('Start from a template')).toHaveCount(0)
  }
  await type.selectOption('Image')
  await expect(dialog.getByLabel('Aspect ratio')).toBeVisible()
  await expect(dialog.getByLabel('Negative prompt')).toBeVisible()
  await expect(dialog.getByLabel('Duration', { exact: true })).toHaveCount(0)
  await expect(dialog.getByLabel('Frame rate')).toHaveCount(0)
  await expect(dialog.getByText('Cover image or video', { exact: true })).toBeVisible()
  await dialog.getByLabel('Aspect ratio').fill('3:2')
  await type.selectOption('Video')
  await expect(dialog.getByLabel('Duration', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Frame rate')).toBeVisible()
  await dialog.getByLabel('Frame rate').fill('30')
  await type.selectOption('Image-to-Video')
  await expect(dialog.getByLabel('Frame rate')).toHaveValue('30')
  await type.selectOption('Code')
  await expect(dialog.getByLabel('Aspect ratio')).toHaveCount(0)
  await type.selectOption('Image')
  await expect(dialog.getByLabel('Aspect ratio')).toHaveValue('3:2')
  await type.selectOption('Code')
  await dialog.getByLabel('Title', { exact: true }).fill('Code draft')
  await dialog.getByPlaceholder('Write your prompt').fill('Write a Python function')
  await dialog.getByLabel('Model / tool').fill('Code model')
  await button(p, 'Save prompt').click()
  await expect(button(p, 'Code draft')).toBeVisible()
  await button(p, 'Actions for Code draft').click()
  await button(p, 'Edit').click()
  await expect(type).toHaveValue('Code')
  await expect(dialog.getByLabel('Model / tool')).toHaveValue('Code model')
  await expect(dialog.getByLabel('Aspect ratio')).toHaveCount(0)
  await type.selectOption('Image')
  await expect(dialog.getByLabel('Aspect ratio')).toHaveValue('3:2')
})
