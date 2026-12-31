import { createClient } from '@supabase/supabase-js'
import { url, key, configured } from './config'
import { collections } from './starters'
import { readLibrary, type Library, normalize, type Prompt, type PublicPrompt, type Sort } from './model'
import { checkMedia } from './media'
import { archiveId, isPublishedArchiveEntry } from './publicPaths'

const db = configured
  ? createClient(url, key, {
      auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            cache: 'no-store',
            referrerPolicy: 'no-referrer',
            signal: AbortSignal.any([AbortSignal.timeout(20000), ...(init?.signal ? [init.signal] : [])]),
          }),
      },
    })
  : null
function client() {
  if (!db) throw Error('Community access is not configured. Your local library is available.')
  return db
}
export type Account = { id: string; email: string; admin: boolean }
export function subscribe(
  onChange: (a: Account | null) => void,
  warn: (message: string) => void,
  recovery: (id: string | undefined) => void,
) {
  const fromLink = new URLSearchParams(location.search).has('code')
  let revision = 0
  let identity: string | undefined
  const subscription = client().auth.onAuthStateChange((event, session) => {
    const current = ++revision
    const user = session?.user
    if (event === 'INITIAL_SESSION' && new URLSearchParams(location.search).has('code')) {
      // A successful PKCE exchange removes the code before INITIAL_SESSION.
      const currentUrl = new URL(location.href)
      currentUrl.searchParams.delete('code')
      history.replaceState(history.state, '', currentUrl)
      warn(
        'This sign-in or reset link could not be verified. Request a new link and open it in the same browser.',
      )
    }
    if (user?.id !== identity) recovery(undefined)
    if (fromLink && event === 'PASSWORD_RECOVERY' && user) recovery(user.id)
    if (!user) {
      identity = undefined
      onChange(null)
      return
    }
    const account = { id: user.id, email: user.email || 'Signed in', admin: false }
    if (identity !== user.id) onChange(account)
    identity = user.id
    // Keep database operations outside the Supabase auth callback.
    setTimeout(async () => {
      if (current !== revision) return
      const { data, error } = await client().from('profiles').select('role').eq('id', user.id).maybeSingle()
      if (current !== revision) return
      if (error) warn('Could not load your role. Sign in again to retry.')
      onChange({ ...account, admin: data?.role === 'admin' })
    }, 0)
  })
  return () => {
    revision++
    subscription.data.subscription.unsubscribe()
  }
}
export async function authenticate(
  mode: 'login' | 'signup' | 'google' | 'logout',
  email = '',
  password = '',
) {
  const { auth } = client()
  const redirectTo = location.origin + '/'
  if (mode === 'google') {
    // Verify the provider is available before sending the user away from the library.
    const response = await fetch(url + '/auth/v1/settings', {
      headers: { apikey: key },
      signal: AbortSignal.timeout(6000),
    })
    if (!response.ok || !(await response.json()).external?.google)
      throw Error('Google sign-in is unavailable. Try again later or use email.')
    const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
    if (error) throw error
    return
  }
  if (mode === 'logout') {
    const { error } = await auth.signOut({ scope: 'local' })
    if (error) throw error
    return
  }
  const { data, error } =
    mode === 'signup'
      ? await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } })
      : await auth.signInWithPassword({ email, password })
  if (error) throw error
  return !!data.session
}
export async function requestRecovery(email: string) {
  const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/' })
  if (error?.status === 429) throw Error('Too many requests. Wait before requesting another email.')
  if (error && error.code !== 'user_not_found')
    throw Error('Unable to request a reset email. Please try again later.')
}

export async function finishRecovery(password: string) {
  const { error } = await client().auth.updateUser({ password })
  if (error)
    throw Error(
      error.code === 'same_password'
        ? 'Please choose a different password.'
        : 'Could not update your password. Check your connection or request another link.',
    )
}

const fields =
  'id,status,title,content,category,prompt_type,tags,media_url,media_type,model_name,aspect_ratio,resolution,duration_seconds,fps,style,negative_prompt,seed,camera_movement,created_at'
function toPublic(row: Record<string, unknown>, source: PublicPrompt['source']): PublicPrompt {
  const raw = String(row.media_url || '')
  const prefix = url + '/storage/v1/object/public/prompt-media/'
  let mediaUrl = ''
  try {
    const parsed = new URL(raw)
    if (parsed.href.startsWith(prefix)) mediaUrl = parsed.href
  } catch {
    /* No valid preview for this prompt. */
  }
  const status =
    row.status === 'published' || row.status === 'pending' || row.status === 'hidden' ? row.status : undefined
  return { ...normalize(row), source, mediaUrl, status }
}
export const pageSize = 50
const currentFields = `${fields},updated_at` as const
function archiveOrder(sort: Sort) {
  return {
    column: sort === 'Title A–Z' ? 'title' : sort === 'Last edited' ? 'updated_at' : 'created_at',
    ascending: sort === 'Title A–Z' || sort === 'Oldest first',
  }
}
export async function browse(
  source: PublicPrompt['source'],
  pending: boolean,
  start: number,
  owner: string | undefined,
  signal: AbortSignal,
  kind: string,
  sort: Sort,
) {
  const query = client()
    .from(source)
    .select(source === 'prompt_suggestions' ? fields : currentFields)
  let scope = owner ? query.eq('created_by', owner) : query.eq('status', pending ? 'pending' : 'published')
  const publiclyListed = !pending && !owner && source !== 'prompt_suggestions'
  if (publiclyListed && kind)
    scope = kind === 'Untagged' ? scope.eq('tags', '{}') : scope.eq('prompt_type', kind)
  const { column, ascending } = publiclyListed
    ? archiveOrder(sort)
    : { column: 'created_at', ascending: pending }
  const { data: page, error } = await scope
    .order(column, { ascending })
    .order('id')
    .range(start, start + pageSize)
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(9000)]))
    .overrideTypes<Record<string, unknown>[], { merge: false }>()
  if (error) throw Error('Could not reach the community archive. Check your connection and try again.')
  // PostgREST ranges are inclusive. Sign only the 50 entries the user can actually see.
  const data = page.slice(0, pageSize)
  return { prompts: await withPreviews(data, source), more: page.length > pageSize }
}

export async function searchArchive(
  keywords: string,
  kind: string,
  feed: 'all' | 'prompts' | 'community_prompts',
  sort: Sort,
  start: number,
  signal: AbortSignal,
) {
  const { column, ascending } = archiveOrder(sort)
  const { data, error } = await client()
    .rpc('search_prompt_archive', { keywords, kind, feed })
    .order(column, { ascending })
    .order('source')
    .order('id')
    .range(start, start + pageSize)
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(9000)]))
  if (error) throw Error('Could not search all public prompts. Please try again.')
  const rows: Record<string, unknown>[] = data.slice(0, pageSize)
  return { prompts: await withPreviews(rows, 'archive'), more: data.length > pageSize }
}

export async function publishedPrompt(
  source: 'prompts' | 'community_prompts',
  id: string,
  signal: AbortSignal,
) {
  // The explicit publication filter applies even for an administrator or the original author.
  const { data, error } = await client()
    .from(source)
    .select(currentFields)
    .eq('id', id)
    .eq('status', 'published')
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(9000)]))
    .maybeSingle()
  if (error) throw Error('Could not open this public prompt.')
  if (data?.status !== 'published' || data.id !== id) return
  return (await withPreviews([data], source))[0]
}
async function withPreviews(data: Record<string, unknown>[], source: PublicPrompt['source'] | 'archive') {
  const prompts = data.map((item) =>
    toPublic(
      item,
      source === 'archive' ? (item.source === 'community_prompts' ? 'community_prompts' : 'prompts') : source,
    ),
  )
  const paths = data
    .map((row) => String(row.media_url || ''))
    .filter((path) => /^private:[a-f0-9-]{36}\/[a-f0-9-]{36}\.[a-z]+$/.test(path))
    .map((s) => s.slice(8))
  if (paths.length) {
    const { data: links } = await client().storage.from('prompt-previews').createSignedUrls(paths, 3600)
    const urls = new Map(links?.filter((l) => l.signedUrl).map((l) => [l.path, l.signedUrl]))
    for (const [i, row] of data.entries()) {
      if (String(row.media_url).startsWith('private:'))
        prompts[i].mediaUrl = urls.get(String(row.media_url).slice(8)) || ''
    }
  }
  return prompts
}
function payload(p: Prompt, userId: string) {
  if (p.content.length > 50000 || !p.content.trim())
    throw Error('Public prompts must contain 1 to 50,000 characters.')
  return {
    title: p.title,
    content: p.content,
    category: p.category,
    prompt_type: p.promptType,
    tags: p.tags,
    model_name: p.modelName || null,
    aspect_ratio: p.aspectRatio || null,
    resolution: p.resolution || null,
    duration_seconds: p.durationSeconds ? Number(p.durationSeconds) : null,
    fps: p.fps ? Number(p.fps) : null,
    style: p.style || null,
    negative_prompt: p.negativePrompt || null,
    seed: p.seed || null,
    camera_movement: p.cameraMovement || null,
    created_by: userId,
  }
}
export async function contribute(p: Prompt, file: File | null, account: Account) {
  const row = payload(p, account.id)
  const bucket = client().storage.from('prompt-previews')
  let path = '',
    media_url: string | null = null
  if (file) {
    checkMedia(file, true)
    path = account.id + '/' + crypto.randomUUID() + '.' + file.type.split('/')[1]
    const { error } = await bucket.upload(path, file, { contentType: file.type })
    if (error)
      throw Error(
        /daily public preview upload limit reached/i.test(error.message)
          ? 'Daily public preview upload limit reached. Try again after midnight UTC.'
          : 'Could not upload this preview. Check your connection, daily upload limit, or file.',
      )
    media_url = 'private:' + path
  }
  const { error } = await client()
    .from(account.admin ? 'prompts' : 'community_prompts')
    .insert({
      ...row,
      status: account.admin ? 'published' : 'pending',
      media_url,
      media_type: file?.type || null,
    })
  if (error) {
    if (path) await bucket.remove([path])
    throw Error(
      /daily community submission limit reached/i.test(error.message)
        ? 'Daily community submission limit reached (10). Try again after midnight UTC.'
        : 'Could not submit this prompt. Check your sign-in and try again.',
    )
  }
}
export async function bulkPublish(items: Prompt[], account: Account) {
  if (!account.admin) throw Error('Admin access required.')
  const { error } = await client()
    .from('prompts')
    .insert(items.map((p) => ({ ...payload(p, account.id), status: 'published' })))
  if (error) throw Error('Import failed. Check the prompt fields and sign-in before retrying.')
}
export async function moderate(item: PublicPrompt, approve: boolean) {
  const { error } =
    item.source === 'prompt_suggestions'
      ? await client().rpc('review_prompt_suggestion', { suggestion_id: item.id, approve })
      : await client()
          .from('community_prompts')
          .update({ status: approve ? 'published' : 'hidden', updated_at: new Date().toISOString() })
          .eq('id', item.id)
          .eq('status', 'pending')
          .select('id')
          .single()
  if (error) throw Error('Review failed. Refresh the queue and check your permissions.')
}

export const canUnpublish = isPublishedArchiveEntry

export async function unpublish(item: PublicPrompt, account: Account | null) {
  if (!account?.admin || !canUnpublish(item))
    throw Error('Only administrators can unpublish a published archive entry.')
  // Existing database policies enforce the admin role independently of this UI guard.
  // Keep the publication filter so a stale action cannot change a record already hidden.
  const { data, error } = await client()
    .from(item.source)
    .update({
      status: item.source === 'prompts' ? 'archived' : 'hidden',
      updated_at: new Date().toISOString(),
    })
    .eq('id', item.id)
    .eq('status', 'published')
    .select('id')
    .single()
  if (error || data?.id !== item.id)
    throw Error('Could not unpublish this prompt. Refresh the archive and check your permissions.')
}

export function canWithdraw(item: PublicPrompt) {
  return (
    item.source === 'community_prompts' &&
    (item.status === 'pending' || item.status === 'published' || item.status === 'hidden') &&
    archiveId.test(item.id)
  )
}

export async function withdrawSubmission(item: PublicPrompt, account: Account | null) {
  if (!account || !canWithdraw(item)) throw Error('You can only withdraw your own community submission.')
  const { data, error } = await client()
    .from('community_prompts')
    .delete()
    .eq('id', item.id)
    .eq('created_by', account.id)
    .select('id,media_url')
    .single()
  if (error || data?.id !== item.id)
    throw Error('Could not confirm withdrawal. Refresh My submissions before retrying.')

  const raw = String(data.media_url || '')
  if (!raw) return 'Submission withdrawn'
  // Trust only the exact path returned by the confirmed delete, not the card's signed preview URL.
  const legacyPrefix = url + '/storage/v1/object/public/prompt-media/'
  const bucket = raw.startsWith('private:') ? 'prompt-previews' : 'prompt-media'
  const path = raw.startsWith('private:')
    ? raw.slice(8)
    : raw.startsWith(legacyPrefix)
      ? raw.slice(legacyPrefix.length)
      : ''
  const [folder, filename, ...rest] = path.split('/')
  const incomplete = 'Submission withdrawn. Preview retained or cleanup could not be confirmed.'
  if (
    folder !== account.id ||
    rest.length ||
    !filename ||
    !/^[a-zA-Z0-9_.-]{1,128}$/.test(filename) ||
    filename === '.' ||
    filename === '..'
  )
    return incomplete

  // Storage RLS also prevents deleting a file referenced by another archive record.
  try {
    const { data: removed, error: cleanupError } = await client().storage.from(bucket).remove([path])
    if (cleanupError || removed?.length !== 1) return incomplete
    return 'Submission and preview removed'
  } catch {
    return incomplete
  }
}

export const reportReasons = {
  spam: 'Spam or misleading content',
  harmful: 'Harmful or abusive content',
  privacy: 'Private or personal information',
  copyright: 'Copyright concern',
  other: 'Other',
} as const
export type ReportReason = keyof typeof reportReasons
export type PromptReport = {
  id: string
  source: 'prompts' | 'community_prompts'
  prompt_id: string
  reason: ReportReason
  details: string
  created_at: string
}

export async function reportPrompt(
  item: PublicPrompt,
  reason: ReportReason,
  details: string,
  account: Account | null,
) {
  if (
    !account ||
    !isPublishedArchiveEntry(item) ||
    !Object.hasOwn(reportReasons, reason) ||
    details.length > 500
  )
    throw Error('Sign in and choose a reason for a published archive prompt.')
  const { error } = await client().from('prompt_reports').insert({
    source: item.source,
    prompt_id: item.id,
    reason,
    details: details.trim(),
  })
  if (error?.code === '23505') throw Error('You have already reported this prompt.')
  if (error && /daily report limit reached/i.test(error.message))
    throw Error('Daily report limit reached (10). Try again after midnight UTC.')
  if (error) throw Error('Could not send this report. The prompt may no longer be public.')
}

export async function readReports(start: number, account: Account | null, signal: AbortSignal) {
  if (!account?.admin) throw Error('Admin access required.')
  const { data, error } = await client()
    .from('prompt_reports')
    .select('id,source,prompt_id,reason,details,created_at')
    .eq('status', 'open')
    .order('created_at')
    .order('id')
    .range(start, start + pageSize)
    .abortSignal(signal)
  if (error) throw Error('Could not load reports. Check your connection and permissions.')
  return { reports: data.slice(0, pageSize) as PromptReport[], more: data.length > pageSize }
}

export async function reviewReport(
  report: PromptReport,
  decision: 'dismiss' | 'unpublish',
  account: Account | null,
) {
  if (!account?.admin) throw Error('Admin access required.')
  const { error } = await client().rpc('review_prompt_report', { report_id: report.id, decision })
  if (error) throw Error('Review failed. Refresh reports and check your permissions.')
}

// Keep the owner filter even with RLS so a sign-in change cannot redirect an in-flight write.
export async function readPersonal(owner: string) {
  const { data, error } = await client()
    .from('personal_libraries')
    .select('revision,library')
    .eq('user_id', owner)
    .maybeSingle()
  if (error) throw Error('Could not load your private library. Check your connection and retry.')
  if (!data) return { revision: null, library: { prompts: [], categories: [...collections] } }
  if (!data.revision || !data.library) throw Error('Your library could not be read safely.')
  const library = readLibrary(JSON.stringify(data.library))
  if (library.prompts.some((p) => p.mediaId && !p.mediaId.startsWith('personal:' + owner + '/')))
    throw Error('A preview in this library has an invalid reference.')
  return { revision: String(data.revision), library }
}

export async function writePersonal(owner: string, expected: string | null, library: Library) {
  const revision = crypto.randomUUID()
  const table = client().from('personal_libraries')
  const mutation = expected
    ? table.update({ library, revision }).eq('user_id', owner).eq('revision', expected)
    : table.insert({ user_id: owner, library, revision })
  const { data, error } = await mutation.select('revision').maybeSingle()
  if (error?.code === '23505' || (!error && !data))
    throw Error('Your library changed on another device. Copy any edits and reload before saving.')
  if (error?.code === '23514')
    throw Error('This library exceeds the 8 MB text limit. Export a backup and reduce the import size.')
  if (error || data?.revision !== revision)
    throw Error('Could not confirm the save. Check your connection and reload to verify your library.')
  return revision
}

export function personalBucket() {
  return client().storage.from('personal-previews')
}

export type VitalCount = {
  metric: 'LCP' | 'CLS' | 'INP'
  good: number
  needs_improvement: number
  poor: number
}
export async function readVitals(): Promise<VitalCount[]> {
  const { data, error } = await client().rpc('prompt_vital_report')
  if (error) throw Error('Could not load site performance.')
  return data
}
