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
async function mock(page: Page, admin = false) {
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
  await expect(button(p, user.email + ' Community account')).toBeVisible()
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
  await button(p, 'Share prompt').click()
  await p.getByLabel('Title', { exact: true }).fill('My suggestion')
  await p.getByPlaceholder('Write your prompt').fill('A short description')
  await button(p, 'Send for review').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(writes).toMatchObject([{ status: 'pending', created_by: id, title: 'My suggestion' }])
  await button(p, user.email + ' Community account').click()
  await button(p, 'Sign out').click()
  await expect(button(p, 'Guest user Sign in')).toBeVisible()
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
  await button(p, 'Share prompt').click()
  await p.getByLabel('Title', { exact: true }).fill('New curated prompt')
  await p.getByPlaceholder('Write your prompt').fill('A curated prompt')
  await button(p, 'Publish prompt').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(writes[1]).toMatchObject({ status: 'published', title: 'New curated prompt' })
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
