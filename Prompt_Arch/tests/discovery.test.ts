import test from 'node:test'
import assert from 'node:assert/strict'
import { handleDiscovery } from '../server/discovery.ts'
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../src/origin.ts'

const env = {
  VERCEL_ENV: 'production',
  PROMPT_ARCH_PUBLIC_ORIGIN: 'https://prompt.example.test',
  VITE_SUPABASE_URL: 'https://local-discovery-test.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
}
const shell =
  '<!doctype html><html><head><title>Generic</title><meta name="description" content="Generic description"><meta http-equiv="Content-Security-Policy" content="script-src &#39;self&#39;"></head><body><div id="root"></div></body></html>'
const id = '00000000-0000-4000-abcd-000000000001'
const other = '00000000-0000-4000-abcd-000000000002'
const owner = '00000000-0000-4000-abcd-000000000003'
const asset = owner + '/00000000-0000-4000-abcd-000000000004.webp'
const payload = {
  id,
  status: 'published',
  title: '</title><script>attack()</script> "Title"',
  content: 'Try <img src=x onerror=attack()> person@example.com with this public example.',
  media_type: 'image/webp',
  media_url: 'private:' + asset,
}
const req = (path: string, method = 'GET') =>
  new Request('https://untrusted.example' + path, {
    method,
    headers: { Cookie: 'session=fixture', Authorization: 'Bearer private-session-fixture' },
  })
const readShell = async () => shell

test('server renders only published rows, escapes content, strips emails from previews and does not forward sessions', async () => {
  const requestFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    assert.equal(url.origin, env.VITE_SUPABASE_URL)
    assert.equal(url.pathname, '/rest/v1/prompts')
    assert.equal(url.searchParams.get('status'), 'eq.published')
    assert.equal(url.searchParams.get('id'), 'eq.' + id)
    assert.equal(url.searchParams.get('select'), 'id,status,title,content,media_url,media_type')
    const headers = new Headers(init?.headers)
    assert.equal(headers.get('apikey'), env.VITE_SUPABASE_PUBLISHABLE_KEY)
    assert.equal(headers.has('Authorization'), false)
    assert.equal(headers.has('Cookie'), false)
    return Response.json([payload])
  }
  const result = await handleDiscovery(req('/p/curated/' + id), { env, requestFetch, readShell })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Cache-Control'), 'no-store')
  const html = await result.text()
  assert.match(html, /&lt;\/title&gt;&lt;script&gt;attack\(\)&lt;\/script&gt;/)
  assert.match(html, /<meta property="og:image" content="https:\/\/prompt\.example\.test\/p-image\/curated\//)
  assert.match(html, /rel="canonical" href="https:\/\/prompt\.example\.test\/p\/curated\//)
  assert.match(html, /<main class="empty"><h1>/)
  assert.ok(html.includes('Content-Security-Policy'))
  assert.ok(!html.includes('<script>attack()'))
  assert.ok(!html.includes('<img src=x'))
  assert.ok(!html.includes('person@example.com'))
  assert.ok(!html.includes('private-session-fixture'))
  assert.ok(!html.includes('untrusted.example'))
  const head = await handleDiscovery(req('/p/curated/' + id, 'HEAD'), { env, requestFetch, readShell })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
})

test('hidden, pending, mismatched and invalid references fail closed, including image links', async () => {
  for (const row of [
    { ...payload, status: 'hidden' },
    { ...payload, status: 'pending' },
    { ...payload, id: other },
  ]) {
    const requestFetch: typeof fetch = async () => Response.json([row])
    for (const path of ['/p/curated/', '/p-image/curated/']) {
      const result = await handleDiscovery(req(path + id), { env, requestFetch, readShell })
      assert.equal(result.status, 404)
      assert.match(result.headers.get('X-Robots-Tag') ?? '', /noindex/)
      assert.ok(!(await result.text()).includes('attack'))
    }
  }
  let fetched = false
  const requestFetch: typeof fetch = async () => {
    fetched = true
    return Response.json([])
  }
  assert.equal(
    (await handleDiscovery(req('/p/personal_libraries/' + id), { env, requestFetch, readShell })).status,
    404,
  )
  assert.equal(fetched, false)
  assert.equal(
    (await handleDiscovery(req('/p/curated/photo', 'POST'), { env, requestFetch, readShell })).status,
    405,
  )
  const preview = await handleDiscovery(req('/p/curated/' + id), {
    env: { VERCEL_ENV: 'preview', VERCEL_URL: 'preview.example.test' },
    requestFetch,
    readShell,
  })
  assert.equal(preview.status, 503)
  const unsafePreview = await handleDiscovery(req('/p/curated/' + id), {
    env: {
      ...env,
      VERCEL_ENV: 'preview',
      VITE_SUPABASE_URL: SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: SUPABASE_PUBLISHABLE_KEY,
    },
    requestFetch,
    readShell,
  })
  assert.equal(unsafePreview.status, 503)
  const offline = await handleDiscovery(req('/p/curated/' + id), {
    env: { ...env, VITE_PROMPT_ARCH_OFFLINE: 'true' },
    requestFetch,
    readShell,
  })
  assert.equal(offline.status, 503)
  assert.equal(fetched, false)
})

test('public image endpoint signs only a published archive preview, not arbitrary URLs', async () => {
  let signed = 0
  const requestFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname.startsWith('/rest/')) return Response.json([payload])
    signed++
    assert.equal(url.pathname, '/storage/v1/object/sign/prompt-previews/' + asset)
    assert.deepEqual(JSON.parse(String(init?.body)), { expiresIn: 120 })
    return Response.json({ signedURL: '/object/sign/prompt-previews/' + asset + '?token=fixture' })
  }
  const result = await handleDiscovery(req('/p-image/member/' + id), { env, requestFetch, readShell })
  assert.equal(result.status, 302)
  assert.equal(
    result.headers.get('Location'),
    env.VITE_SUPABASE_URL + '/storage/v1/object/sign/prompt-previews/' + asset + '?token=fixture',
  )
  assert.equal(signed, 1)
  const foreign: typeof fetch = async () =>
    Response.json([{ ...payload, media_url: 'https://evil.example/photo.webp' }])
  const fallback = await handleDiscovery(req('/p-image/member/' + id), {
    env,
    requestFetch: foreign,
    readShell,
  })
  assert.equal(fallback.headers.get('Location'), env.PROMPT_ARCH_PUBLIC_ORIGIN + '/covers/arch.webp')
})

test('sitemap includes canonical bundled and published entry URLs, never pending records or private rows', async () => {
  const requestFetch: typeof fetch = async (input) => {
    const url = new URL(String(input))
    assert.equal(url.searchParams.get('status'), 'eq.published')
    assert.equal(url.searchParams.get('select'), 'id,status')
    return Response.json(
      url.pathname.endsWith('/community_prompts')
        ? [{ id: other, status: 'pending' }]
        : [{ id, status: 'published' }],
    )
  }
  const response = await handleDiscovery(req('/sitemap.xml'), { env, requestFetch, readShell })
  assert.equal(response.status, 200)
  const xml = await response.text()
  assert.match(xml, /<urlset xmlns=/)
  assert.ok(xml.includes('/p/curated/photo'))
  assert.ok(xml.includes('/p/curated/' + id))
  assert.ok(!xml.includes(other))
  assert.ok(!xml.includes('private'))
  const robots = await handleDiscovery(req('/robots.txt'), { env, requestFetch, readShell })
  assert.match(await robots.text(), /Sitemap: https:\/\/prompt\.example\.test\/sitemap\.xml/)
  const preview = await handleDiscovery(req('/sitemap.xml'), {
    env: { ...env, VERCEL_ENV: 'preview' },
    requestFetch,
    readShell,
  })
  assert.equal(preview.status, 404)
})
