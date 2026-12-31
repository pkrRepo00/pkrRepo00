import { checkAccessibility } from './accessibility'
import { handleDiscovery } from '../server/discovery.ts'
import { test, expect, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const id = '00000000-0000-4000-abcd-000000000001'
const entry = {
  id: 'row',
  title: 'Curated test',
  content: 'Explain {{subject}}',
  category: 'Writing',
  tags: ['ideas'],
  prompt_type: 'Text',
  model_name: 'Notebook',
}
const user = {
  id,
  email: 'reader@example.org',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
}
type Snapshot = { library: { prompts: { title: string }[] }; revision: string; user_id: string }
async function mock(page: Page, admin = false, db: { row?: Snapshot; offline?: boolean } = {}) {
  const writes: Record<string, unknown>[] = []
  await page.route('https://*.supabase.co/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const json = (body: unknown) => route.fulfill({ json: body })
    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        },
      })
    if (path.endsWith('/token'))
      return json({
        user,
        access_token: 'local-test-only',
        refresh_token: 'local-test-only',
        expires_in: 3600,
        token_type: 'bearer',
      })
    if (path.endsWith('/user')) return json(user)
    if (path.endsWith('/logout')) return json({})
    if (path.endsWith('/profiles')) return json([{ role: admin ? 'admin' : 'user' }])
    if (path.endsWith('/personal_libraries')) {
      if (db.offline) return route.fulfill({ status: 400, json: { message: 'offline' } })
      if (req.method() === 'GET') return json(db.row ? [db.row] : [])
      const body = req.postDataJSON()
      if (req.method() === 'POST') {
        if (db.row) return route.fulfill({ status: 409, json: { code: '23505' } })
        expect(body.user_id).toEqual(id)
      } else {
        const params = new URL(req.url()).searchParams
        expect(params.get('user_id')).toBe('eq.' + id)
        if (params.get('revision') !== 'eq.' + db.row?.revision) return json([])
      }
      db.row = { ...db.row, ...body }
      return json([{ revision: body.revision }])
    }
    if (req.method() === 'PATCH' || req.method() === 'POST') {
      writes.push(req.postDataJSON())
      return req.method() === 'PATCH' ? json({ id: 'row' }) : route.fulfill({ status: 201 })
    }
    if (path.endsWith('/prompts')) return json([entry])
    if (path.endsWith('/community_prompts')) return json([{ ...entry, title: 'Submitted test' }])
    return json([])
  })
  return writes
}
async function login(p: Page) {
  await button(p, 'Guest user Sign in').click()
  await p.getByLabel('Email address').fill(user.email)
  await p.getByLabel('Password', { exact: true }).fill('test-fixture')
  await button(p, 'Sign in with email').click()
  await expect(button(p, user.email + ' My account')).toBeVisible()
}
test('browse public archive, switch feeds, save locally and submit for moderation', async ({ page: p }) => {
  const writes = await mock(p)
  await p.goto('/')
  await button(p, 'Community').click()
  await button(p, 'Curated test').click()
  await button(p, 'Save to library').click()
  await button(p, 'Community uploads').click()
  await expect(button(p, 'Submitted test')).toBeVisible()
  await p.getByRole('button', { name: /All prompts/ }).click()
  await button(p, 'Curated test').click()
  await expect(p.getByRole('dialog')).toContainText('Notebook')
  await button(p, 'Close dialog').click()
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'New prompt options').click()
  await button(p, 'Share publicly').click()
  await p.getByLabel('Title', { exact: true }).fill('My suggestion')
  await p.getByPlaceholder('Write your prompt').fill('A short description')
  await button(p, 'Send for review').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(writes).toMatchObject([{ status: 'pending', created_by: id, title: 'My suggestion' }])
  await button(p, user.email + ' My account').click()
  await button(p, 'Sign out').click()
  await expect(button(p, 'Guest user Sign in')).toBeVisible()
})
test('Community add menu creates private prompts by default and public sharing is separate', async ({
  page: p,
}) => {
  const state: { row?: Snapshot } = {}
  const writes = await mock(p, false, state)
  await p.goto('/')
  await p.setViewportSize({ width: 390, height: 812 })
  await button(p, 'Toggle navigation').click()
  await button(p, 'Community').click()
  await button(p, 'New prompt options').click()
  const privateChoice = button(p, 'Private prompt')
  const box = await privateChoice.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(390)
  await privateChoice.click()
  await expect(p.getByRole('dialog')).toContainText('New prompt')
  await p.getByLabel('Title', { exact: true }).fill('Guest private note')
  await p.getByPlaceholder('Write your prompt').fill('Local content')
  await button(p, 'Save prompt').click()
  await expect(button(p, 'Guest private note')).toBeVisible()

  await p.setViewportSize({ width: 1000, height: 812 })
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'New prompt options').click()
  await button(p, 'Private prompt').click()
  await p.getByLabel('Title', { exact: true }).fill('My private note')
  await p.getByPlaceholder('Write your prompt').fill('Private content')
  await button(p, 'Save prompt').click()
  await expect(button(p, 'My private note')).toBeVisible()
  expect(state.row?.library.prompts).toMatchObject([{ title: 'My private note' }])
  expect(writes).toEqual([])
  await button(p, 'Community').click()
  await button(p, 'New prompt options').click()
  await button(p, 'Share publicly').click()
  await p.getByLabel('Title', { exact: true }).fill('Public submission')
  await p.getByPlaceholder('Write your prompt').fill('Public content')
  await button(p, 'Send for review').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(writes).toMatchObject([{ title: 'Public submission', status: 'pending' }])
  expect(state.row?.library.prompts).toMatchObject([{ title: 'My private note' }])
})

test('admin reviews pending submissions and publishes to curated archive', async ({ page: p }) => {
  const writes = await mock(p, true)
  await p.goto('/')
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'Review queue').click()
  await button(p, 'Approve').click()
  await button(p, 'Publish').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(writes[0]).toMatchObject({ status: 'published' })
  await button(p, 'New prompt options').click()
  await button(p, 'Share publicly').click()
  await p.getByLabel('Title', { exact: true }).fill('New curated prompt')
  await p.getByPlaceholder('Write your prompt').fill('A curated prompt')
  await button(p, 'Publish prompt').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(writes[1]).toMatchObject({ status: 'published', title: 'New curated prompt' })
})
test('administrators unpublish database publications with confirmation and old links stop opening', async ({
  page: p,
  browser,
}) => {
  await mock(p, true)
  const publications = {
    prompts: { ...entry, id, title: 'Curated publication', status: 'published' },
    community_prompts: {
      ...entry,
      id: '00000000-0000-4000-abcd-000000000002',
      title: 'Community publication',
      status: 'published',
    },
  }
  const writes: string[] = []
  let fail = false
  async function archive(page: Page) {
    await page.route(/https:\/\/[^/]+\.supabase\.co\/rest\/v1\/(prompts|community_prompts)\?/, (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const table = url.pathname.split('/').at(-1) as keyof typeof publications
      const record = publications[table]
      if (request.method() === 'GET') {
        expect(url.searchParams.get('status')).toBe('eq.published')
        return route.fulfill({ json: record.status === 'published' ? [record] : [] })
      }
      expect(request.method()).toBe('PATCH')
      expect(url.searchParams.get('id')).toBe('eq.' + record.id)
      expect(url.searchParams.get('status')).toBe('eq.published')
      expect(url.searchParams.get('select')).toBe('id')
      const status = table === 'prompts' ? 'archived' : 'hidden'
      expect(request.postDataJSON()).toEqual({ status, updated_at: expect.any(String) })
      writes.push(table)
      if (fail) return route.fulfill({ status: 403, json: { message: 'Denied' } })
      record.status = status
      return route.fulfill({ json: { id: record.id } })
    })
  }
  await archive(p)
  await p.goto('/')
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'Actions for Photorealistic image').click()
  await expect(button(p, 'Unpublish')).toHaveCount(0)
  await p.keyboard.press('Escape')

  await button(p, 'Actions for Curated publication').click()
  await button(p, 'Unpublish').click()
  await expect(p.getByRole('dialog')).toContainText('private copies will not change')
  await button(p, 'Cancel').click()
  expect(writes).toEqual([])
  await expect(button(p, 'Curated publication')).toBeVisible()

  await button(p, 'Actions for Curated publication').click()
  await button(p, 'Unpublish').click()
  fail = true
  await button(p, 'Unpublish').click()
  await expect(p.getByRole('alert')).toContainText('Could not unpublish')
  fail = false
  await button(p, 'Unpublish').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(button(p, 'Curated publication')).toHaveCount(0)

  await button(p, 'Community uploads').click()
  await button(p, 'Actions for Community publication').click()
  await button(p, 'Unpublish').click()
  await button(p, 'Unpublish').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(button(p, 'Community publication')).toHaveCount(0)
  expect(writes).toEqual(['prompts', 'prompts', 'community_prompts'])
  expect(publications.prompts.status).toBe('archived')
  expect(publications.community_prompts.status).toBe('hidden')

  const guest = await browser.newPage()
  await mock(guest)
  await archive(guest)
  for (const [feed, record] of [
    ['curated', publications.prompts],
    ['member', publications.community_prompts],
  ] as const) {
    for (const page of [p, guest]) {
      await page.goto('/?prompt=' + feed + '.' + record.id)
      await expect(page.getByRole('dialog')).toContainText('no longer public')
    }
  }
  await guest.close()
})

test('guests and members cannot unpublish published prompts', async ({ page: p }) => {
  const writes = await mock(p)
  await p.route('https://*.supabase.co/rest/v1/prompts?**', (r) =>
    r.fulfill({ json: [{ ...entry, id, title: 'Curated publication', status: 'published' }] }),
  )
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', (r) =>
    r.fulfill({ json: [{ ...entry, id, title: 'Community publication', status: 'published' }] }),
  )
  await p.goto('/')
  for (const signedIn of [false, true]) {
    if (signedIn) await login(p)
    await button(p, 'Community').click()
    await button(p, 'Actions for Curated publication').click()
    await expect(button(p, 'Unpublish')).toHaveCount(0)
    await p.keyboard.press('Escape')
    await button(p, 'Community uploads').click()
    await button(p, 'Actions for Community publication').click()
    await expect(button(p, 'Unpublish')).toHaveCount(0)
    await p.keyboard.press('Escape')
  }
  expect(writes).toEqual([])
})

test('daily submission quota errors remain visible without discarding the draft', async ({ page: p }) => {
  await mock(p)
  await p.route('https://*.supabase.co/rest/v1/community_prompts**', (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({
          status: 400,
          json: { code: 'P0001', message: 'Daily community submission limit reached (10 per UTC day).' },
        })
      : r.fallback(),
  )
  await p.goto('/')
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'New prompt options').click()
  await button(p, 'Share publicly').click()
  await p.getByLabel('Title', { exact: true }).fill('Quota draft')
  await p.getByPlaceholder('Write your prompt').fill('Keep my text')
  await button(p, 'Send for review').click()
  await expect(p.getByRole('alert')).toContainText('Daily community submission limit reached (10)')
  await expect(p.getByPlaceholder('Write your prompt')).toHaveValue('Keep my text')
})

test('community failure and retry do not block offline library', async ({ page: p }) => {
  await p.route('https://*.supabase.co/**', (r) =>
    r.fulfill({ status: 400, json: { message: 'Unavailable' } }),
  )
  await p.goto('/')
  await button(p, 'Community').click()
  await expect(button(p, 'Try again')).toBeVisible()
  await button(p, 'Photorealistic image').click()
  await button(p, 'Save to library').click()
  await mock(p)
  await button(p, 'Try again').click()
  await expect(button(p, 'Curated test')).toBeVisible()
  await p.getByRole('button', { name: /All prompts/ }).click()
  await expect(p.getByRole('article')).toHaveCount(13)
})
test('contributor uploads a fresh private preview without exposing a public media URL', async ({
  page: p,
}) => {
  const writes = await mock(p)
  let upload = ''
  await p.route('https://*.supabase.co/storage/v1/object/prompt-previews/**', (route) => {
    upload = new URL(route.request().url()).pathname
    return route.fulfill({ json: { Key: upload } })
  })
  await p.goto('/')
  await login(p)
  await button(p, 'New prompt').click()
  await p
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Prompt type', exact: true })
    .selectOption('Image')
  await p.getByLabel('Title', { exact: true }).fill('Mediterranean Minimalism')
  await p.getByPlaceholder('Write your prompt').fill('A beautiful arch')
  await button(p, 'Save prompt').click()
  await button(p, 'Actions for Mediterranean Minimalism').click()
  await button(p, 'Share publicly…').click()
  await expect(p.getByLabel('Title', { exact: true })).toHaveValue('Mediterranean Minimalism')
  await expect(p.locator('.covers')).toHaveCount(0)
  await p.getByText('Public preview', { exact: true }).click()
  await p.locator('input[type=file]').setInputFiles('public/covers/arch.webp')
  await button(p, 'Send for review').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(upload).toContain('prompt-previews/' + id + '/')
  expect(writes[0]).toMatchObject({
    media_url: 'private:' + upload.split('prompt-previews/')[1],
    media_type: 'image/webp',
    status: 'pending',
  })
})

test('private saves follow the account across devices, protect newer edits and disappear on sign-out', async ({
  page: p,
  browser,
}) => {
  const db: { row?: Snapshot } = {}
  await mock(p, false, db)
  await p.goto('/')
  await login(p)
  await expect(button(p, 'Browse public prompts')).toBeVisible()
  await button(p, 'Browse public prompts').click()
  await button(p, 'Curated test').click()
  await button(p, 'Save to library').click()
  await expect.poll(() => db.row?.library.prompts.length).toBe(1)
  await p.getByRole('button', { name: /My library/ }).click()
  await button(p, 'Favorite Curated test').click()
  await expect(button(p, 'Favorite Curated test')).toHaveAttribute('aria-pressed', 'true')
  const second = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await mock(second, false, db)
  await second.goto('http://127.0.0.1:4191/')
  await button(second, 'Toggle navigation').click()
  await button(second, 'Guest user Sign in').click()
  await second.getByLabel('Email address').fill(user.email)
  await second.getByLabel('Password', { exact: true }).fill('test-fixture')
  await button(second, 'Sign in with email').click()
  await expect(button(second, 'Favorite Curated test')).toHaveAttribute('aria-pressed', 'true')
  await button(second, 'Actions for Curated test').click()
  await button(second, 'Edit').click()
  await second.getByLabel('Title', { exact: true }).fill('Private revision')
  await button(second, 'Save changes').click()
  await expect(button(second, 'Private revision')).toBeVisible()
  await second.close()
  await button(p, 'Favorite Curated test').click()
  await expect(p.getByText(/library changed on another device/)).toBeVisible()
  await button(p, 'Refresh library').click()
  await expect(button(p, 'Private revision')).toBeVisible()
  expect(await p.evaluate(() => localStorage.getItem('prompt-arch-library-v1'))).toBeNull()
  await p.reload()
  await expect(button(p, 'Private revision')).toBeVisible()
  await button(p, user.email + ' My account').click()
  await button(p, 'Sign out').click()
  await expect(button(p, 'Guest user Sign in')).toBeVisible()
  await expect(button(p, 'Private revision')).toHaveCount(0)
})

test('browser prompts require confirmation and a failed account load never falls back to guest data', async ({
  page: p,
}) => {
  const db: { row?: Snapshot; offline?: boolean } = { offline: true }
  await mock(p, false, db)
  await p.goto('/')
  await button(p, 'New prompt').click()
  await p.getByLabel('Title', { exact: true }).fill('Guest note')
  await p.getByPlaceholder('Write your prompt').fill('An idea')
  await button(p, 'Save prompt').click()
  await expect(button(p, 'Guest note')).toBeVisible()
  await login(p)
  await expect(button(p, 'Try again')).toBeVisible()
  await expect(button(p, 'Guest note')).toHaveCount(0)
  db.offline = false
  await button(p, 'Try again').click()
  await button(p, 'Import prompts').click()
  await button(p, 'Review browser prompts').click()
  await expect(p.getByRole('dialog')).toContainText('1 prompt ready')
  await p.getByText('Review prompt titles').click()
  await expect(p.getByRole('dialog')).toContainText('Guest note')
  expect(db.row).toBeUndefined()
  await button(p, 'Import').click()
  await expect(button(p, 'Guest note')).toBeVisible()
  expect(db.row?.library.prompts).toHaveLength(1)
  await button(p, 'Actions for Guest note').click()
  await button(p, 'Delete').click()
  await expect(p.getByRole('dialog')).toContainText('on all devices')
  await button(p, 'Delete prompt').click()
  await expect(button(p, 'Guest note')).toHaveCount(0)
  expect(db.row?.library.prompts).toHaveLength(0)
  await button(p, user.email + ' My account').click()
  await button(p, 'Sign out').click()
  await expect(button(p, 'Guest note')).toBeVisible()
})

test('Google callback opens My library and private previews survive a reload without publication', async ({
  page: p,
}) => {
  const writes = await mock(p)
  await p.route('https://*.supabase.co/auth/v1/settings', (r) =>
    r.fulfill({ json: { external: { google: true } } }),
  )
  await p.route('https://*.supabase.co/auth/v1/authorize**', (r) => {
    const params = new URL(r.request().url()).searchParams
    expect(params.get('provider')).toBe('google')
    expect(params.get('code_challenge')).toBeTruthy()
    const location = params.get('redirect_to')
    expect(location).toBe('http://127.0.0.1:4191/')
    return r.fulfill({ status: 302, headers: { location: location + '?code=fixture-code' } })
  })
  let upload = ''
  await p.route('https://*.supabase.co/storage/v1/object/**', (r) => {
    const path = new URL(r.request().url()).pathname
    if (r.request().method() === 'POST') {
      upload = path
      return r.fulfill({ json: { Key: path } })
    }
    expect(path).toBe(upload)
    expect(r.request().method()).toBe('GET')
    expect(r.request().headers()['authorization']).toBe('Bearer local-test-only')
    return r.fulfill({ path: 'public/covers/leaf.webp', contentType: 'image/webp' })
  })
  await p.goto('/')
  await button(p, 'Guest user Sign in').click()
  await button(p, 'Continue with Google').click()
  await expect(button(p, user.email + ' My account')).toBeVisible()
  await expect(button(p, 'Browse public prompts')).toBeVisible()
  await button(p, 'New prompt').click()
  await p
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Prompt type', exact: true })
    .selectOption('Image')
  await p.getByLabel('Title', { exact: true }).fill('Private leaf')
  await p.getByPlaceholder('Write your prompt').fill('A close-up photo')
  await p.getByText('Cover image or video').click()
  await p.locator('input[type=file]').setInputFiles('public/covers/leaf.webp')
  await button(p, 'Save prompt').click()
  await expect(p.locator('article img')).toHaveAttribute('src', /^blob:/)
  expect(upload).toContain('/object/personal-previews/' + id + '/')
  await p.reload()
  await expect(p.locator('article img')).toHaveAttribute('src', /^blob:/)
  expect(writes).toHaveLength(0)
})

test('a new archive includes a public collection, with guest edits kept out of Community', async ({
  page: p,
}) => {
  await mock(p)
  await p.route('https://*.supabase.co/rest/v1/prompts?**', (r) => r.fulfill({ json: [] }))
  await p.goto('/')
  await button(p, 'Actions for Mediterranean Minimalism').click()
  await button(p, 'Edit').click()
  await p.getByLabel('Title', { exact: true }).fill('My guest draft')
  await button(p, 'Save changes').click()
  await expect(button(p, 'My guest draft')).toBeVisible()
  await login(p)
  await button(p, 'Community').click()
  await expect(p.getByRole('article')).toHaveCount(19)
  await expect(button(p, 'My guest draft')).toHaveCount(0)
  await button(p, 'Mediterranean Minimalism').click()
  await button(p, 'Save to library').click()
  await p.getByRole('button', { name: /My library/ }).click()
  await expect(p.getByRole('article')).toHaveCount(1)
  await expect(button(p, 'Mediterranean Minimalism')).toBeVisible()
})

test('new email accounts get a passphrase minimum while existing sign-ins still work', async ({
  page: p,
}) => {
  await mock(p)
  await p.goto('/')
  await button(p, 'Guest user Sign in').click()
  await button(p, 'New here? Create account').click()
  const password = p.getByLabel('Password', { exact: true })
  await expect(password).toHaveAttribute('minlength', '15')
  await p.getByLabel('Email address').fill(user.email)
  await password.fill('test-fixture')
  await button(p, 'Create account').click()
  await expect(password).toBeFocused()
  await button(p, 'Already a member? Sign in').click()
  await button(p, 'Sign in with email').click()
  await expect(button(p, user.email + ' My account')).toBeVisible()
})

test('submission history is scoped to the author and stays separate from published uploads', async ({
  page: p,
}) => {
  await mock(p)
  let status = 'pending'
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback()
    const q = new URL(r.request().url()).searchParams
    if (q.has('created_by')) {
      expect(q.get('created_by')).toBe('eq.' + id)
      expect(q.has('status')).toBe(false)
      return r.fulfill({ json: [{ ...entry, title: 'Member draft', status }] })
    }
    expect(q.get('status')).toBe('eq.published')
    return r.fulfill({ json: [] })
  })
  await p.goto('/')
  await button(p, 'Community').click()
  await expect(button(p, 'My submissions')).toHaveCount(0)
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'New prompt options').click()
  await button(p, 'Share publicly').click()
  await p.getByLabel('Title', { exact: true }).fill('Member draft')
  await p.getByPlaceholder('Write your prompt').fill('New text')
  await button(p, 'Send for review').click()
  await expect(button(p, 'My submissions')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('article')).toContainText('In review')
  await button(p, 'Member draft').click()
  await expect(button(p, 'Copy public link')).toHaveCount(0)
  await button(p, 'Close dialog').click()
  await expect(button(p, 'Approve')).toHaveCount(0)
  status = 'hidden'
  await button(p, 'Refresh archive').click()
  await expect(p.locator('article')).toContainText('Not published')
  await button(p, 'Community uploads').click()
  await expect(p.getByText('No published prompts yet')).toBeVisible()
  status = 'published'
  await button(p, 'My submissions').click()
  await expect(p.locator('article')).toContainText('Published')
})

test('authors withdraw their own submissions only after confirmation and cleanup follows the confirmed delete', async ({
  page: p,
}) => {
  await mock(p)
  const second = '00000000-0000-4000-abcd-000000000002'
  const path = id + '/00000000-0000-4000-abcd-000000000009.webp'
  let records = [
    { ...entry, id, title: 'My pending prompt', status: 'pending' },
    { ...entry, id: second, title: 'My published prompt', status: 'published' },
  ]
  const operations: string[] = []
  let failRow = false
  let failFile = false
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', (r) => {
    const req = r.request()
    const q = new URL(req.url()).searchParams
    if (req.method() === 'GET') {
      return r.fulfill({
        json: q.has('created_by') ? records : records.filter((row) => row.status === 'published'),
      })
    }
    expect(req.method()).toBe('DELETE')
    expect(q.get('created_by')).toBe('eq.' + id)
    expect(q.get('select')).toBe('id,media_url')
    const target = q.get('id')?.slice(3)
    operations.push('row:' + target)
    if (failRow) return r.fulfill({ status: 403, json: { message: 'Denied' } })
    records = records.filter((row) => row.id !== target)
    return r.fulfill({ json: { id: target, media_url: 'private:' + path } })
  })
  await p.route('https://*.supabase.co/storage/v1/object/prompt-previews', (r) => {
    expect(r.request().method()).toBe('DELETE')
    expect(r.request().postDataJSON()).toEqual({ prefixes: [path] })
    operations.push('preview')
    return r.fulfill(failFile ? { status: 403, json: { message: 'Retained' } } : { json: [{ name: path }] })
  })
  await p.goto('/')
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'Community uploads').click()
  await button(p, 'Actions for My published prompt').click()
  await expect(button(p, 'Withdraw')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await button(p, 'My submissions').click()
  await button(p, 'Actions for My pending prompt').click()
  await button(p, 'Withdraw').click()
  await button(p, 'Cancel').click()
  expect(operations).toEqual([])
  await button(p, 'Actions for My pending prompt').click()
  await button(p, 'Withdraw').click()
  failRow = true
  await button(p, 'Withdraw').click()
  await expect(p.getByRole('alert')).toContainText('Could not confirm withdrawal')
  expect(operations).toEqual(['row:' + id])
  failRow = false
  await button(p, 'Withdraw').click()
  await expect(button(p, 'My pending prompt')).toHaveCount(0)
  await expect(p.getByText('Submission and preview removed')).toBeVisible()
  expect(operations).toEqual(['row:' + id, 'row:' + id, 'preview'])
  await button(p, 'Actions for My published prompt').click()
  await button(p, 'Withdraw').click()
  failFile = true
  await button(p, 'Withdraw').click()
  await expect(button(p, 'My published prompt')).toHaveCount(0)
  await expect(
    p.getByText('Submission withdrawn. Preview retained or cleanup could not be confirmed.'),
  ).toBeVisible()
  expect(operations.slice(-2)).toEqual(['row:' + second, 'preview'])
})

test('paging advances by source rows even when the second page overlaps in full', async ({ page: p }) => {
  await mock(p)
  const starts: number[] = []
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', (r) => {
    const q = new URL(r.request().url()).searchParams
    const start = Number(q.get('offset'))
    expect(q.get('limit')).toBe('51')
    starts.push(start)
    return r.fulfill({
      json: Array.from({ length: start === 100 ? 50 : 51 }, (_, i) => ({
        ...entry,
        id: String((start === 100 ? 100 : 0) + i),
      })),
    })
  })
  await p.goto('/')
  await button(p, 'Community').click()
  await button(p, 'Community uploads').click()
  const load = button(p, 'Load more from archive')
  await expect(p.locator('.total')).toHaveText('50')
  await load.click()
  await expect(load).toBeEnabled()
  await load.click()
  await expect(p.locator('.total')).toHaveText('100')
  await expect(load).toHaveCount(0)
  expect(starts).toEqual([0, 50, 100])
})
test('offscreen account previews wait until the user scrolls near them', async ({ page: p }) => {
  await p.setViewportSize({ width: 960, height: 680 })
  await mock(p)
  const prompts = Array.from({ length: 36 }, (_, i) => ({
    title: 'Preview ' + i,
    content: 'Body',
    id: String(i),
    mediaId: 'personal:' + id + '/00000000-0000-4000-abcd-' + String(i).padStart(12, '0'),
    mediaType: 'image/webp',
    createdAt: '2026-01-01T00:00:00Z',
  }))
  await p.route('https://*.supabase.co/rest/v1/personal_libraries?**', (r) =>
    r.fulfill({ json: [{ revision: id, library: { prompts, categories: [] } }] }),
  )
  let reads = 0
  await p.route('https://*.supabase.co/storage/v1/object/**', (r) => {
    reads++
    return r.fulfill({ path: 'public/covers/leaf.webp', contentType: 'image/webp' })
  })
  await p.goto('/')
  await login(p)
  const cards = p.getByRole('article')
  await expect(cards).toHaveCount(36)
  await expect(cards.first().locator('img')).toHaveAttribute('src', /^blob:/)
  expect(reads).toBeLessThan(18)
  await expect(cards.last().locator('img')).toHaveCount(0)
  await cards.last().scrollIntoViewIfNeeded()
  await expect(cards.last().locator('img')).toHaveAttribute('src', /^blob:/)
})

test('copy public link opens a bundled prompt in a fresh browser and a saved copy stays private', async ({
  page: p,
  browser,
}) => {
  await mock(p)
  await p.goto('/')
  await button(p, 'Community').click()
  await button(p, 'Photorealistic image').click()
  await button(p, 'Copy public link').click()
  await expect(p.getByText('Link copied')).toBeVisible()
  const link = await p.evaluate(() => navigator.clipboard.readText())
  expect(link).toBe('http://127.0.0.1:4191/p/curated/photo')
  const recipient = await browser.newPage()
  await mock(recipient)
  await recipient.route('**/p/curated/photo', async (route) => {
    const response = await handleDiscovery(new Request(route.request().url()), {
      env: { VERCEL_ENV: 'production', PROMPT_ARCH_PUBLIC_ORIGIN: 'https://prompt.example.test' },
      requestFetch: async () => {
        throw Error('Bundled pages never query Supabase')
      },
    })
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    })
  })
  await recipient.goto(link)
  await expect(recipient).toHaveTitle('Photorealistic image | Prompt Arch')
  await expect(recipient.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Photorealistic image | Prompt Arch',
  )
  await expect(recipient.getByRole('dialog')).toContainText('Photorealistic image')
  await button(recipient, 'Save to library').click()
  await expect(recipient).toHaveURL('http://127.0.0.1:4191/')
  await recipient.getByRole('button', { name: /All prompts/ }).click()
  await button(recipient, 'Photorealistic image').click()
  await expect(recipient.getByRole('dialog')).toBeVisible()
  await expect(button(recipient, 'Copy public link')).toHaveCount(0)
  await recipient.close()
})
test('direct links request only published records, support retry and handle missing prompts', async ({
  page: p,
}) => {
  await mock(p)
  let available = false
  let published = true
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', (r) => {
    const q = new URL(r.request().url()).searchParams
    if (!q.has('id')) return r.fulfill({ json: [] })
    expect(q.get('id')).toBe('eq.' + id)
    expect(q.get('status')).toBe('eq.published')
    if (!available) return r.fulfill({ status: 400, json: { message: 'offline' } })
    return r.fulfill({ json: published ? [{ ...entry, id, status: 'published' }] : [] })
  })
  await p.goto('/?prompt=member.' + id)
  await expect(p.getByRole('dialog')).toContainText('Could not reach')
  available = true
  await button(p, 'Try again').click()
  await expect(p.getByRole('dialog')).toContainText('Curated test')
  await button(p, 'Close dialog').click()
  published = false
  await p.goto('/?prompt=member.' + id)
  await expect(p.getByRole('dialog')).toContainText('no longer public')
  await p.goto('/?prompt=member.unknown')
  await expect(p.getByRole('dialog')).toContainText('no longer public')
  await button(p, 'Browse Community').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
})

test('members report published prompts from shared links without sending identity or private content', async ({
  page: p,
}) => {
  await mock(p)
  let submitted = false
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', (r) =>
    r.fulfill({ json: [{ ...entry, id, status: 'published', title: 'Reportable prompt' }] }),
  )
  await p.route('https://*.supabase.co/rest/v1/prompt_reports**', (r) => {
    expect(r.request().method()).toBe('POST')
    expect(r.request().postDataJSON()).toEqual({
      source: 'community_prompts',
      prompt_id: id,
      reason: 'privacy',
      details: 'Possible privacy concern',
    })
    if (submitted) return r.fulfill({ status: 409, json: { code: '23505', message: 'Duplicate' } })
    submitted = true
    return r.fulfill({ status: 201 })
  })
  await p.goto('/p/member/' + id)
  await button(p, 'Report prompt').click()
  await expect(p.getByRole('dialog')).toContainText('Sign in')
  await p.getByLabel('Email address').fill(user.email)
  await p.getByLabel('Password', { exact: true }).fill('test-fixture')
  await button(p, 'Sign in with email').click()
  await button(p, 'Report prompt').click()
  await p.getByRole('combobox', { name: 'Reason', exact: true }).selectOption('privacy')
  await p.getByLabel('Optional details').fill('Possible privacy concern')
  await button(p, 'Submit report').click()
  await expect(p.getByRole('dialog')).toContainText('Report submitted')
  await button(p, 'Done').click()
  await button(p, 'Report prompt').click()
  await p.getByRole('combobox', { name: 'Reason', exact: true }).selectOption('privacy')
  await p.getByLabel('Optional details').fill('Possible privacy concern')
  await button(p, 'Submit report').click()
  await expect(p.getByRole('alert')).toContainText('already reported')
  await button(p, 'Cancel').click()
  await button(p, 'Close dialog').click()
  await expect(button(p, 'Report queue')).toHaveCount(0)
  await p.goto('/p/curated/photo')
  await expect(p.getByRole('dialog')).toContainText('Photorealistic image')
  await expect(button(p, 'Report prompt')).toHaveCount(0)
})

test('administrators review reports, dismiss or unpublish without exposing reporter identity', async ({
  page: p,
}) => {
  await mock(p, true)
  let visible = true
  const firstReport = '00000000-0000-4000-abcd-000000000007'
  const secondReport = '00000000-0000-4000-abcd-000000000008'
  let reports = [
    {
      id: firstReport,
      source: 'prompts',
      prompt_id: id,
      reason: 'spam',
      details: 'Check the content',
      created_at: '2026-12-30T00:00:00Z',
    },
    {
      id: secondReport,
      source: 'prompts',
      prompt_id: id,
      reason: 'privacy',
      details: 'Another concern',
      created_at: '2026-12-30T00:00:00Z',
    },
  ]
  const reviews: { report_id: string; decision: string }[] = []
  await p.route('https://*.supabase.co/rest/v1/prompts?**', (r) =>
    r.fulfill({
      json: visible ? [{ ...entry, id, status: 'published', title: 'Public report target' }] : [],
    }),
  )
  await p.route('https://*.supabase.co/rest/v1/prompt_reports?**', (r) => {
    const q = new URL(r.request().url()).searchParams
    expect(q.get('status')).toBe('eq.open')
    expect(q.get('select')).toBe('id,source,prompt_id,reason,details,created_at')
    return r.fulfill({ json: reports })
  })
  await p.route('https://*.supabase.co/rest/v1/rpc/review_prompt_report**', (r) => {
    const body = r.request().postDataJSON()
    reviews.push(body)
    if (body.decision === 'unpublish') {
      visible = false
      reports = []
    } else reports = reports.filter((report) => report.id !== body.report_id)
    return r.fulfill({ json: null })
  })
  await p.goto('/')
  await login(p)
  await button(p, 'Community').click()
  await expect(button(p, 'Public report target')).toBeVisible()
  await button(p, 'Report queue').click()
  const queue = p.getByRole('dialog', { name: 'Report queue' })
  const first = queue.locator('section').filter({ hasText: 'Spam or misleading content' })
  await first.getByRole('button', { name: 'Dismiss' }).click()
  await button(p, 'Dismiss').click()
  await expect(queue.getByText('Spam or misleading content')).toHaveCount(0)
  const second = queue.locator('section').filter({ hasText: 'Private or personal information' })
  await expect(second.getByRole('link', { name: 'View public prompt' })).toHaveAttribute(
    'href',
    '/p/curated/' + id,
  )
  await second.getByRole('button', { name: 'Unpublish' }).click()
  await button(p, 'Unpublish').click()
  await expect(queue.getByText('No open reports.')).toBeVisible()
  await queue.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(button(p, 'Public report target')).toHaveCount(0)
  expect(reviews).toEqual([
    { report_id: firstReport, decision: 'dismiss' },
    { report_id: secondReport, decision: 'unpublish' },
  ])
})

test('account and moderation views support keyboard access and mobile layout', async ({ page: p }) => {
  await mock(p, true)
  await p.goto('/')
  await button(p, 'Guest user Sign in').focus()
  await p.keyboard.press('Enter')
  await expect(p.getByLabel('Email address')).toBeFocused()
  await checkAccessibility(p)
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await login(p)
  await button(p, 'Community').click()
  await button(p, 'Review queue').click()
  await expect(button(p, 'Approve')).toBeVisible()
  await p.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await checkAccessibility(p)
  await button(p, 'My submissions').click()
  await expect(p.locator('.submission-status')).toBeVisible()
  await checkAccessibility(p)
})

test('email recovery uses the provider callback and validates confirmation before updating', async ({
  page: p,
}) => {
  await mock(p)
  let callback = ''
  let updates = 0
  await p.route('https://*.supabase.co/auth/v1/recover**', (r) => {
    const url = new URL(r.request().url())
    callback = url.searchParams.get('redirect_to') || ''
    expect(new URL(callback).origin).toBe('http://127.0.0.1:4191')
    expect(r.request().postDataJSON()).toMatchObject({ email: user.email, code_challenge_method: 's256' })
    return r.fulfill({ json: {} })
  })
  await p.route('https://*.supabase.co/auth/v1/user**', (r) => {
    if (r.request().method() === 'PUT') updates++
    return r.fulfill({ json: user })
  })
  await p.goto('/')
  await button(p, 'Guest user Sign in').click()
  await p.getByLabel('Email address').fill(user.email)
  await button(p, 'Forgot password?').click()
  await expect(p.getByLabel('Email address')).toHaveValue(user.email)
  await button(p, 'Send reset link').click()
  await expect(p.getByRole('dialog')).toContainText('If this email has an account')
  const returnUrl = new URL(callback)
  returnUrl.searchParams.set('code', 'recovery-fixture')
  await p.goto(returnUrl.href)
  const newPassword = p.getByLabel('New password', { exact: true })
  await expect(newPassword).toBeVisible()
  await expect(p).toHaveURL('http://127.0.0.1:4191/')
  await newPassword.fill('a local test phrase')
  const repeat = p.getByLabel('Confirm password')
  await repeat.fill('a different test phrase')
  await button(p, 'Update password').click()
  await expect(p.getByRole('alert')).toContainText('do not match')
  expect(updates).toBe(0)
  await repeat.fill('a local test phrase')
  await button(p, 'Update password').click()
  await button(p, 'Open my library').click()
  expect(updates).toBe(1)
  await expect(button(p, 'Browse public prompts')).toBeVisible()
})

test('expired links and rate limits give safe recovery guidance', async ({ page: p }) => {
  await mock(p)
  await p.route('https://*.supabase.co/auth/v1/recover**', (r) =>
    r.fulfill({ status: 429, json: { message: 'limited' } }),
  )
  await p.goto('/#error=access_denied&error_code=otp_expired')
  await expect(p.getByText(/link is invalid or expired/)).toBeVisible()
  await expect(p).toHaveURL('http://127.0.0.1:4191/')
  await button(p, 'Guest user Sign in').click()
  await button(p, 'Forgot password?').click()
  await p.getByLabel('Email address').fill(user.email)
  await button(p, 'Send reset link').click()
  await expect(p.getByRole('alert')).toContainText('Too many requests')
  await button(p, 'Back to sign in').click()
  await expect(button(p, 'Sign in with email')).toBeVisible()
})

test('Community search finds older public entries in both feeds, narrows results and stays out of private search', async ({
  page: p,
}) => {
  await mock(p)
  const requests: { keywords: string; kind: string; feed: string }[] = []
  await p.route('https://*.supabase.co/rest/v1/rpc/search_prompt_archive**', (r) => {
    const data = r.request().postDataJSON()
    requests.push(data)
    const results = [
      { ...entry, status: 'published', source: 'prompts', title: 'Ancient Acorn' },
      {
        ...entry,
        status: 'published',
        source: 'community_prompts',
        title: 'Member Acorn',
        prompt_type: 'Image',
        id,
      },
    ]
    return r.fulfill({
      json: results.filter(
        (x) => (data.feed === 'all' || x.source === data.feed) && (!data.kind || data.kind === x.prompt_type),
      ),
    })
  })
  await p.goto('/')
  const search = p.getByRole('searchbox')
  await search.fill('personal words')
  await expect(p.getByText('No matching prompts')).toBeVisible()
  await button(p, 'Community').click()
  await expect(button(p, 'Curated test')).toBeVisible()
  await search.fill('acorn')
  await expect(button(p, 'Ancient Acorn')).toBeVisible()
  await expect(button(p, 'Member Acorn')).toBeVisible()
  expect(requests).toEqual([{ keywords: 'acorn', kind: '', feed: 'all' }])
  await button(p, 'Community uploads').click()
  await expect.poll(() => requests.at(-1)?.feed).toBe('community_prompts')
  await expect(button(p, 'Member Acorn')).toBeVisible()
  await expect(button(p, 'Ancient Acorn')).toHaveCount(0)
  await button(p, 'All public').click()
  await expect(button(p, 'Ancient Acorn')).toBeVisible()
  await button(p, 'Image').click()
  await expect.poll(() => requests.at(-1)?.kind).toBe('Image')
  await expect(button(p, 'Member Acorn')).toBeVisible()
  await button(p, 'Clear search').click()
  await expect(button(p, 'All public')).toHaveCount(0)
})

test('public type filters and last-edited sorting apply before paging without a search term', async ({
  page: p,
}) => {
  await mock(p)
  const records = Array.from({ length: 52 }, (_, n) => ({
    ...entry,
    id: 'mock-' + n,
    title: n === 51 ? 'Older matching video' : 'Text ' + n,
    prompt_type: n === 51 ? 'Video' : 'Text',
    status: 'published',
    tags: n === 51 ? [] : ['tagged'],
    created_at: new Date(Date.UTC(2025, 0, 52 - n)).toISOString(),
    updated_at: new Date(Date.UTC(2026, 0, n + 1)).toISOString(),
  }))
  const requests: URLSearchParams[] = []
  await p.route('https://*.supabase.co/rest/v1/community_prompts?**', (r) => {
    const q = new URL(r.request().url()).searchParams
    requests.push(q)
    expect(q.get('status')).toBe('eq.published')
    const kind = q.get('prompt_type')?.slice(3)
    const untagged = q.get('tags') === 'eq.{}'
    const order = q.get('order') || ''
    const rows = records
      .filter((row) => (!kind || row.prompt_type === kind) && (!untagged || !row.tags.length))
      .sort((a, b) =>
        order.startsWith('updated_at.desc')
          ? b.updated_at.localeCompare(a.updated_at)
          : b.created_at.localeCompare(a.created_at),
      )
    const offset = Number(q.get('offset'))
    return r.fulfill({ json: rows.slice(offset, offset + 51) })
  })
  await p.goto('/')
  await button(p, 'Community').click()
  await button(p, 'Community uploads').click()
  await expect(button(p, 'Text 0')).toBeVisible()
  await expect(button(p, 'Older matching video')).toHaveCount(0)
  await button(p, 'Video').click()
  await expect(button(p, 'Older matching video')).toBeVisible()
  expect(requests.at(-1)?.get('prompt_type')).toBe('eq.Video')
  expect(requests.at(-1)?.get('offset')).toBe('0')
  await button(p, 'All').click()
  await expect(button(p, 'Text 0')).toBeVisible()
  await button(p, 'Sort prompts, Newest first').click()
  await button(p, 'Last edited').click()
  await expect.poll(() => requests.at(-1)?.get('order')).toBe('updated_at.desc,id.asc')
  expect(requests.at(-1)?.get('select')).toContain('updated_at')
  await expect(p.getByRole('article').first()).toContainText('Older matching video')
  await button(p, 'More prompt types').click()
  await button(p, 'Untagged').click()
  await expect.poll(() => requests.at(-1)?.get('tags')).toBe('eq.{}')
  await expect(p.getByRole('article')).toHaveCount(1)
  await expect(p.getByRole('searchbox')).toHaveValue('')
})

test('Core Web Vitals are opt-in and send only a rating without a session or page URL', async ({
  page: p,
}) => {
  await mock(p)
  const send = 'https://*.supabase.co/rest/v1/rpc/record_prompt_vital'
  const packets: string[] = []
  let loaded = 0
  p.on('request', (req) => {
    if (req.url().includes('/assets/web-vitals-')) loaded++
  })
  await p.route(send, async (r) => {
    const req = r.request()
    const headers = await req.allHeaders()
    expect(headers['authorization']).toBeUndefined()
    expect(headers.cookie).toBeUndefined()
    expect(headers.referer).toBeUndefined()
    expect(req.method()).toBe('POST')
    const data = req.postDataJSON()
    expect(Object.keys(data).sort()).toEqual(['grade', 'vital'])
    expect(['good', 'needs-improvement', 'poor']).toContain(data.grade)
    expect(['CLS', 'INP', 'LCP']).toContain(data.vital)
    packets.push(data.vital)
    return r.fulfill({ status: 204 })
  })
  const optIn = p.getByLabel('Share performance ratings from this browser')
  await p.goto('/')
  await login(p)
  await button(p, 'Settings').click()
  await expect(optIn).not.toBeChecked()
  await expect(button(p, 'Site performance')).toHaveCount(0)
  await optIn.check()
  expect(loaded).toBe(0)
  expect(packets).toHaveLength(0)
  await p.reload()
  await expect(button(p, 'Browse public prompts')).toBeVisible()
  await expect.poll(() => loaded).toBe(1)
  await p.evaluate(() => document.fonts.ready.then(() => true))
  await button(p, 'Settings').click()
  await expect.poll(() => packets).toContain('LCP')
  await optIn.uncheck()
  const before = packets.length
  await p.reload()
  await expect(button(p, 'Browse public prompts')).toBeVisible()
  await button(p, 'Settings').click()
  await expect(optIn).not.toBeChecked()
  expect(loaded).toBe(1)
  expect(packets).toHaveLength(before)
})

test('browser privacy signals override an existing performance preference', async ({ page: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })
    localStorage.setItem('pa-vitals-opt-in-v1', 'yes')
  })
  await p.goto('/')
  await button(p, 'Settings').click()
  const choice = p.getByLabel('Share performance ratings from this browser')
  await expect(choice).toBeDisabled()
  await expect(choice).not.toBeChecked()
  await expect(p.getByText('Your browser privacy settings have turned off reporting.')).toBeVisible()
})

test('only the admin settings show performance counts, including an empty state and retry', async ({
  page: p,
}) => {
  await mock(p, true)
  let state = 'empty'
  await p.route('https://*.supabase.co/rest/v1/rpc/prompt_vital_report**', (r) => {
    if (state === 'error') return r.fulfill({ status: 400, json: { message: 'Unavailable' } })
    return r.fulfill({
      json:
        state === 'empty'
          ? []
          : [
              { metric: 'LCP', good: 8, needs_improvement: 1, poor: 1 },
              { metric: 'INP', good: 3, needs_improvement: 1, poor: 0 },
            ],
    })
  })
  await p.goto('/')
  await login(p)
  await button(p, 'Settings').click()
  const toggle = button(p, 'Site performance')
  await toggle.click()
  await expect(p.getByText(/No measurements yet/)).toBeVisible()
  await toggle.click()
  state = 'error'
  await toggle.click()
  await expect(p.getByText(/Could not load measurements/)).toBeVisible()
  state = 'loaded'
  await button(p, 'Try again').click()
  await expect(p.getByText('80% good')).toBeVisible()
  await expect(p.getByText('75% good')).toBeVisible()
  await expect(p.getByText('Good 8 · Needs work 1 · Poor 1')).toBeVisible()
  await p.setViewportSize({ width: 390, height: 844 })
  await expect(p.locator('#vital-report')).toBeVisible()
  expect(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await checkAccessibility(p)
})

test('built discovery function renders the exact Vite shell with hashed assets', async () => {
  const api = (await import('../api/discovery.ts')).default
  const result = await api.fetch(new Request('https://prompt.example.test/p/curated/photo'))
  expect(result.status).toBe(200)
  const html = await result.text()
  expect(html).toMatch(/<script type="module" crossorigin src="\/assets\/index-[^"]+\.js">/)
  expect(html).toContain('property="og:title"')
  expect(html).toContain('Content-Security-Policy')
})
