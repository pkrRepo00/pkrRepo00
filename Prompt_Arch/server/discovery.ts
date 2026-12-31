import { readFile } from 'node:fs/promises'
import { builtIn } from '../src/templates.ts'
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../src/origin.ts'
import { archiveId, publicPath, validPublicRef, type PublicFeed } from '../src/publicPaths.ts'

const productionOrigin = 'https://prompt-arch-orpin.vercel.app'
const defaultImage = '/covers/arch.webp'
const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const tables = { curated: 'prompts', member: 'community_prompts' } as const
const fields = 'id,status,title,content,media_url,media_type'
type Options = { env?: NodeJS.ProcessEnv; requestFetch?: typeof fetch; readShell?: () => Promise<string> }
type Backend = { origin: string; key: string; requestFetch: typeof fetch }
type Ref = { feed: PublicFeed; id: string }
type Publication = Ref & {
  title: string
  content: string
  cover: string
  mediaUrl: string
  mediaType: string
}

function publicOrigin(env: NodeJS.ProcessEnv) {
  const value =
    env.PROMPT_ARCH_PUBLIC_ORIGIN ||
    (env.VERCEL_ENV === 'preview' && env.VERCEL_URL ? 'https://' + env.VERCEL_URL : productionOrigin)
  const origin = new URL(value)
  if (origin.protocol !== 'https:' || origin.origin !== value) throw Error('Invalid public origin')
  return origin.origin
}

function backend(env: NodeJS.ProcessEnv, requestFetch: typeof fetch): Backend {
  const customUrl = env.VITE_SUPABASE_URL
  const customKey = env.VITE_SUPABASE_PUBLISHABLE_KEY
  const origin = customUrl ?? SUPABASE_URL
  const key = customKey ?? SUPABASE_PUBLISHABLE_KEY
  // Preview functions must never silently query the production project.
  if (
    env.VITE_PROMPT_ARCH_OFFLINE === 'true' ||
    !customUrl !== !customKey ||
    (env.VERCEL_ENV === 'preview' && (!customUrl || !customKey || origin === SUPABASE_URL)) ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(origin) ||
    !/^sb_publishable_[\w-]+$/.test(key)
  )
    throw Error('Public archive is not configured')
  return { origin, key, requestFetch }
}

async function getRows(db: Backend, table: (typeof tables)[PublicFeed], query: Record<string, string>) {
  const target = new URL('/rest/v1/' + table, db.origin)
  target.search = new URLSearchParams(query).toString()
  const response = await db.requestFetch(target, {
    headers: { apikey: db.key },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error('Public archive unavailable')
  const rows: unknown = await response.json()
  if (!Array.isArray(rows)) throw Error('Invalid archive response')
  return rows as Record<string, unknown>[]
}

async function published(ref: Ref, getBackend: () => Backend): Promise<Publication | undefined> {
  if (ref.feed === 'curated' && !archiveId.test(ref.id)) {
    const item = builtIn.find((p) => p.id === ref.id && p.status === 'published')
    return item
      ? { ...ref, title: item.title, content: item.content, cover: item.cover, mediaUrl: '', mediaType: '' }
      : undefined
  }
  const [row] = await getRows(getBackend(), tables[ref.feed], {
    select: fields,
    id: 'eq.' + ref.id,
    status: 'eq.published',
    limit: '1',
  })
  if (
    row?.id !== ref.id ||
    row.status !== 'published' ||
    typeof row.title !== 'string' ||
    typeof row.content !== 'string'
  )
    return
  return {
    ...ref,
    title: row.title,
    content: row.content,
    cover: '',
    mediaUrl: typeof row.media_url === 'string' ? row.media_url : '',
    mediaType: typeof row.media_type === 'string' ? row.media_type : '',
  }
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
const previewText = (value: string, max: number) =>
  value
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

function imagePath(item: Publication) {
  if (item.cover) return '/covers/' + item.cover + '.webp'
  if (allowedImageTypes.includes(item.mediaType) && item.mediaUrl)
    return '/p-image/' + item.feed + '/' + item.id
  return defaultImage
}

function render(shell: string, item: Publication | undefined, origin: string, noindex: boolean) {
  const title = item ? previewText(item.title, 120) + ' | Prompt Arch' : 'Prompt unavailable | Prompt Arch'
  const description = item
    ? previewText(item.content, 180)
    : 'This prompt is unavailable or no longer public.'
  const meta = (name: string, value: string, attribute = 'property') =>
    '<meta ' + attribute + '="' + name + '" content="' + escapeHtml(value) + '">'
  const canonical = item ? origin + publicPath(item.feed, item.id) : undefined
  const social =
    canonical && item
      ? [
          '<link rel="canonical" href="' + escapeHtml(canonical) + '">',
          meta('og:type', 'website'),
          meta('og:title', title),
          meta('og:description', description),
          meta('og:url', canonical),
          meta('og:image', origin + imagePath(item)),
          meta('twitter:card', 'summary_large_image', 'name'),
          meta('twitter:title', title, 'name'),
          meta('twitter:description', description, 'name'),
          meta('twitter:image', origin + imagePath(item), 'name'),
        ].join('\n')
      : ''
  const main = item
    ? '<main class="empty"><h1>' +
      escapeHtml(previewText(item.title, 120)) +
      '</h1><p>' +
      escapeHtml(previewText(item.content, 1500)) +
      '</p><a href="/">Browse Prompt Arch</a></main>'
    : '<main class="empty"><h1>Prompt unavailable</h1><p>' +
      description +
      '</p><a href="/">Browse Prompt Arch</a></main>'
  return shell
    .replace(/<title>[\s\S]*?<\/title>/i, () => '<title>' + escapeHtml(title) + '</title>')
    .replace(/<meta\b[^>]*\bname="description"[^>]*>/i, () => meta('description', description, 'name'))
    .replace(
      '</head>',
      () => (noindex ? meta('robots', 'noindex, nofollow', 'name') + '\n' : '') + social + '\n</head>',
    )
    .replace('<div id="root"></div>', () => '<div id="root">' + main + '</div>')
}

async function imageLocation(item: Publication, origin: string, getBackend: () => Backend) {
  if (item.cover) return origin + imagePath(item)
  if (!allowedImageTypes.includes(item.mediaType)) return origin + defaultImage
  const db = getBackend()
  const legacy = db.origin + '/storage/v1/object/public/prompt-media/'
  if (item.mediaUrl.startsWith(legacy)) {
    const target = new URL(item.mediaUrl)
    if (target.origin === db.origin && target.pathname.startsWith('/storage/v1/object/public/prompt-media/'))
      return target.href
  }
  const path = item.mediaUrl.startsWith('private:') ? item.mediaUrl.slice(8) : ''
  const match = path.split('/')
  if (
    match.length !== 2 ||
    !archiveId.test(match[0]) ||
    !archiveId.test(match[1].split('.')[0]) ||
    !/^[a-f0-9-]{36}\.[a-z]+$/.test(match[1])
  )
    return origin + defaultImage
  const response = await db.requestFetch(db.origin + '/storage/v1/object/sign/prompt-previews/' + path, {
    method: 'POST',
    headers: { apikey: db.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 120 }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return origin + defaultImage
  const { signedURL } = (await response.json()) as { signedURL?: string }
  if (typeof signedURL !== 'string' || !signedURL.startsWith('/object/sign/prompt-previews/' + path + '?'))
    return origin + defaultImage
  const target = new URL(db.origin + '/storage/v1' + signedURL)
  return target.origin === db.origin && target.pathname === '/storage/v1/object/sign/prompt-previews/' + path
    ? target.href
    : origin + defaultImage
}

async function sitemap(origin: string, db: Backend) {
  const paths = new Set<string>([
    '/',
    ...builtIn.filter((p) => p.status === 'published').map((p) => publicPath('curated', p.id)),
  ])
  for (const feed of ['curated', 'member'] as const) {
    for (let offset = 0; ; offset += 500) {
      const rows = await getRows(db, tables[feed], {
        select: 'id,status',
        status: 'eq.published',
        order: 'id.asc',
        offset: String(offset),
        limit: '500',
      })
      for (const row of rows)
        if (row.status === 'published' && typeof row.id === 'string' && archiveId.test(row.id))
          paths.add(publicPath(feed, row.id))
      if (paths.size > 49999 || offset >= 50000) throw Error('Split the sitemap into multiple pages')
      if (rows.length < 500) break
    }
  }
  const document =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    [...paths].map((path) => '<url><loc>' + escapeHtml(origin + path) + '</loc></url>').join('') +
    '</urlset>'
  if (Buffer.byteLength(document) > 4_000_000) throw Error('Split the sitemap into multiple pages')
  return document
}

export async function handleDiscovery(request: Request, options: Options = {}): Promise<Response> {
  const env = options.env ?? process.env
  const requestFetch = options.requestFetch ?? fetch
  const readShell = options.readShell ?? (() => readFile(process.cwd() + '/dist/index.html', 'utf8'))
  const url = new URL(request.url)
  const pathMatch = url.pathname.match(/^\/(p|p-image)\/([^/]+)\/([^/]+)\/?$/)
  const kind = pathMatch
    ? pathMatch[1] === 'p'
      ? 'page'
      : 'image'
    : url.pathname === '/sitemap.xml'
      ? 'sitemap'
      : url.pathname === '/robots.txt'
        ? 'robots'
        : url.searchParams.get('kind')
  const feed = pathMatch?.[2] ?? url.searchParams.get('feed') ?? ''
  const id = pathMatch?.[3] ?? url.searchParams.get('id') ?? ''
  const noindex =
    env.VERCEL_ENV === 'preview' ||
    env.VERCEL_ENV === 'development' ||
    env.VITE_PROMPT_ARCH_OFFLINE === 'true'
  const respond = (
    body: string | null,
    status: number,
    contentType = 'text/plain; charset=utf-8',
    extra: Record<string, string> = {},
  ) =>
    new Response(request.method === 'HEAD' ? null : body, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': contentType,
        ...(status >= 400 || noindex ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
        ...extra,
      },
    })
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return respond('Method not allowed', 405, undefined, { Allow: 'GET, HEAD' })
  try {
    const origin = publicOrigin(env)
    const getBackend = () => backend(env, requestFetch)
    if (kind === 'robots')
      return respond(
        noindex
          ? 'User-agent: *\nDisallow: /\n'
          : 'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ' + origin + '/sitemap.xml\n',
        200,
      )
    if (kind === 'sitemap')
      return noindex
        ? respond('Not available', 404)
        : respond(await sitemap(origin, getBackend()), 200, 'application/xml; charset=utf-8')
    if (kind !== 'page' && kind !== 'image') return respond('Not available', 404)
    const item = validPublicRef(feed, id) ? await published({ feed, id }, getBackend) : undefined
    if (kind === 'image') {
      if (!item) return respond('Not available', 404)
      return respond(null, 302, undefined, { Location: await imageLocation(item, origin, getBackend) })
    }
    return respond(
      render(await readShell(), item, origin, noindex || !item),
      item ? 200 : 404,
      'text/html; charset=utf-8',
    )
  } catch {
    // Do not include upstream errors, URLs, credentials or content in the response.
    return respond('Public archive temporarily unavailable', 503)
  }
}
