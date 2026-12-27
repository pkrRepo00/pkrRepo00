import { decodePreview, encodePreview } from './media.ts'
import { collections, covers, examples } from './starters.ts'

export const storageKey = 'prompt-arch-library-v1'
export const types = [
  'Text',
  'Image',
  'Video',
  'Code',
  'Image-to-Video',
  'Audio',
  'AI Agent',
  'Workflow',
  'Research',
  'Business',
  'Other',
]
export const settings = {
  modelName: 'Model / tool',
  aspectRatio: 'Aspect ratio',
  resolution: 'Resolution',
  durationSeconds: 'Duration',
  fps: 'Frame rate',
  style: 'Style',
  cameraMovement: 'Camera movement / angle',
  seed: 'Seed / parameters',
}
export type Setting = keyof typeof settings
export type Prompt = Record<Setting, string> & {
  id: string
  title: string
  content: string
  category: string
  tags: string[]
  promptType: string
  negativePrompt: string
  createdAt: string
  updatedAt: string
  favorite: boolean
  cover: string
  mediaId: string
  mediaType: string
  starter: boolean
}
export type Library = { categories: string[]; prompts: Prompt[] }
export type PublicPrompt = Prompt & {
  mediaUrl: string
  status?: 'pending' | 'published' | 'hidden'
  source: 'prompts' | 'community_prompts' | 'prompt_suggestions'
}
export type Feed = 'Curated' | 'Community uploads' | 'My submissions' | 'Review queue' | 'Legacy queue'
export type View = 'All prompts' | 'Favorites' | 'Recent' | 'Community' | 'Collection'
export const sorts = ['Last edited', 'Newest first', 'Oldest first', 'Title A–Z'] as const
export type Sort = (typeof sorts)[number]
const clean = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
export const unique = (values: string[]) => [...new Set(values.filter(Boolean))]
export function tags(value: unknown) {
  return unique(
    (Array.isArray(value) ? value : clean(value).split(',')).map((t) => clean(t).slice(0, 40)),
  ).slice(0, 20)
}
function date(value: unknown, fallback: string) {
  const parsed = Date.parse(clean(value))
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback
}
export function normalize(row: Record<string, unknown>): Prompt {
  const createdAt = date(row.createdAt ?? row.created_at, new Date().toISOString())
  const promptType = clean(row.promptType ?? row.prompt_type ?? row.type) || 'Text'
  const description = row.content ?? row.body ?? row.prompt ?? row.text
  const cover = clean(row.cover)
  return {
    id: clean(row.id) || crypto.randomUUID(),
    title: clean(row.title ?? row.name ?? row.filename).slice(0, 120) || 'Imported prompt',
    content: typeof description === 'string' ? description : '',
    category: clean(row.category) || 'Uncategorized',
    tags: tags(row.tags),
    promptType,
    createdAt,
    updatedAt: date(row.updatedAt ?? row.updated_at, createdAt),
    favorite: row.favorite === true,
    starter: row.starter === true,
    cover: covers.includes(cover) ? cover : '',
    modelName: clean(row.modelName ?? row.model_name),
    aspectRatio: clean(row.aspectRatio ?? row.aspect_ratio),
    resolution: clean(row.resolution),
    durationSeconds: clean(row.durationSeconds ?? row.duration_seconds),
    fps: clean(row.fps),
    style: clean(row.style),
    cameraMovement: clean(row.cameraMovement ?? row.camera_movement),
    seed: clean(row.seed),
    negativePrompt: clean(row.negativePrompt ?? row.negative_prompt),
    mediaId: clean(row.mediaId),
    mediaType: clean(row.mediaType ?? row.media_type),
  }
}

export function withCategories(prompts: Prompt[], categories: unknown[]): Library {
  return {
    prompts,
    categories: unique([...categories.map(clean), ...prompts.map((p) => p.category)]).filter(
      (c) => c !== 'Uncategorized',
    ),
  }
}
export function readLibrary(raw: string | null): Library {
  if (raw === null) {
    const now = Date.now()
    return withCategories(
      examples.map((item, i) =>
        normalize({
          ...item,
          id: 'example-' + i,
          cover: covers[i],
          starter: true,
          createdAt: new Date(now - i * 1000).toISOString(),
        }),
      ),
      collections,
    )
  }
  const data = JSON.parse(raw)
  const rows = Array.isArray(data) ? data : data?.prompts
  if (!Array.isArray(rows)) throw Error('Invalid library')
  const seen = new Set<string>()
  const prompts = rows.map((row) => {
    if (typeof row?.title !== 'string' || typeof row.content !== 'string') throw Error('Invalid prompt')
    const prompt = normalize(row)
    if (seen.has(prompt.id)) prompt.id = crypto.randomUUID()
    seen.add(prompt.id)
    return prompt
  })
  return withCategories(
    prompts,
    Array.isArray(data.categories)
      ? data.categories
      : ['Writing', 'Development', 'Creative', 'Research', 'Productivity'],
  )
}

export function persist(library: Library, previous: string | null, storage: Storage): string {
  if (storage.getItem(storageKey) !== previous)
    throw Error('Library changed in another tab. Reload to see the latest version before saving.')
  const next = JSON.stringify({ ...library, version: 3 })
  storage.setItem(storageKey, next)
  return next
}

const importLimit = 48 * 1024 * 1024

export async function backup(library: Library, includeFiles = false) {
  const prompts = []
  let bytes = 0
  for (const { mediaId, mediaType: _mediaType, starter: _starter, ...p } of library.prompts) {
    const preview = includeFiles && mediaId ? await encodePreview(mediaId) : undefined
    bytes += preview?.length || 0
    if (bytes > importLimit)
      throw Error('Previews exceed the 48 MB backup limit. Export without previews instead.')
    prompts.push({ ...p, preview })
  }
  const text = JSON.stringify(
    {
      app: 'Prompt Arch',
      version: 3,
      exportedAt: new Date().toISOString(),
      categories: library.categories,
      prompts,
    },
    null,
    2,
  )
  if (new Blob([text]).size > importLimit)
    throw Error('Backup exceeds 48 MB. Export without previews instead.')
  return text
}

export function parseImport(filename: string, text: string) {
  if (!/\.json$/i.test(filename)) {
    if (!/\.(md|txt|prompts?)$/i.test(filename)) throw Error('Unsupported file')
    return {
      rows: [
        {
          title: filename.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
          content: text,
          tags: /\.md$/i.test(filename) ? ['markdown'] : [],
        },
      ],
      categories: [],
    }
  }
  const data = JSON.parse(text)
  const rows: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.prompts) ? data.prompts : [data]
  return { rows, categories: Array.isArray(data?.categories) ? (data.categories.map(clean) as string[]) : [] }
}
export async function mergeFiles(library: Library, files: File[], includeFiles = true) {
  const attachments = new Map<string, File>()
  const categories = [...library.categories],
    added: Prompt[] = []
  const key = (p: Prompt) => JSON.stringify([p.title, p.content])
  const seen = new Set(library.prompts.map(key))
  let skipped = 0
  if (files.reduce((sum, f) => sum + f.size, 0) > importLimit)
    throw Error('Select at most 48 MB of files per import.')
  for (const f of files) {
    try {
      if (f.size > 12 * 1024 * 1024 && !/\.json$/i.test(f.name)) throw Error('File too large')
      const parsed = parseImport(f.name, await f.text())
      for (const c of parsed.categories) if (c) categories.push(c)
      for (const item of parsed.rows) {
        const row: Record<string, unknown> =
          typeof item === 'string' ? { content: item } : item && typeof item === 'object' ? { ...item } : {}
        // IDs in other libraries must never point at this browser's blobs or records.
        const prompt = normalize({ ...row, id: '', mediaId: '', mediaType: '', starter: false })
        if (!prompt.content.trim() || seen.has(key(prompt))) {
          skipped++
          continue
        }
        if (includeFiles && row.preview !== undefined) {
          try {
            const file = decodePreview(row.preview)
            prompt.mediaType = file.type
            prompt.mediaId = crypto.randomUUID()
            attachments.set(prompt.mediaId, file)
          } catch {
            // Reject an invalid embedded preview without dropping usable prompt text.
            skipped++
          }
        }
        seen.add(key(prompt))
        added.push(prompt)
      }
    } catch {
      skipped++
    }
  }
  return {
    library: withCategories([...added, ...library.prompts], categories),
    count: added.length,
    skipped,
    attachments,
  }
}

export function fieldNames(text: string) {
  return unique(Array.from(text.matchAll(/\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g), (m) => m[1].trim()))
}
export function fill(text: string, fields: Record<string, string>) {
  return text.replace(
    /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g,
    (match, name: string) => (Object.hasOwn(fields, name.trim()) && fields[name.trim()]?.trim()) || match,
  )
}
export function settingsList(p: Prompt) {
  return (Object.keys(settings) as Setting[])
    .filter((k) => p[k])
    .map((k) => [settings[k], p[k] + (k === 'fps' ? ' fps' : k === 'durationSeconds' ? ' seconds' : '')])
}
export function clipboard(p: Prompt, fields: Record<string, string> = {}, include = true) {
  const parts = [fill(p.content.trim(), fields)]
  const lines = settingsList(p).map(([k, v]) => k + ': ' + v)
  if (include && lines.length) parts.push('Generation settings:\n' + lines.join('\n'))
  if (include && p.negativePrompt) parts.push('Negative prompt (avoid):\n' + p.negativePrompt)
  return parts.join('\n\n')
}
export function visible<P extends Prompt>(prompts: P[], query: string, type: string, sort: Sort) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return prompts
    .filter((p) => {
      if (type === 'Untagged' ? p.tags.length : type && type !== p.promptType) return false
      if (!terms.length) return true
      const text = [
        p.title,
        p.content,
        p.category,
        p.promptType,
        p.negativePrompt,
        ...Object.keys(settings).map((k) => p[k as Setting]),
        ...p.tags,
      ]
        .join(' ')
        .toLowerCase()
      return terms.every((t) => text.includes(t))
    })
    .sort((a, b) =>
      sort === 'Title A–Z'
        ? a.title.localeCompare(b.title)
        : sort === 'Newest first'
          ? b.createdAt.localeCompare(a.createdAt)
          : sort === 'Oldest first'
            ? a.createdAt.localeCompare(b.createdAt)
            : b.updatedAt.localeCompare(a.updatedAt),
    )
}
