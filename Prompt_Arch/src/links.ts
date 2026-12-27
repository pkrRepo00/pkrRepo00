import type { PublicPrompt } from './model'

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const bundled = /^(?:example-[a-z]+|[a-z][a-z0-9]*)$/
export function publicLink(prompt: PublicPrompt) {
  if (prompt.status !== 'published' || prompt.source === 'prompt_suggestions') return ''
  const curated = prompt.source === 'prompts'
  if (!uuid.test(prompt.id) && !(curated && bundled.test(prompt.id))) return ''
  const link = new URL('/', location.origin)
  link.searchParams.set('prompt', (curated ? 'curated.' : 'member.') + prompt.id)
  return link.href
}

export async function resolveLink(value: string, signal: AbortSignal) {
  const parts = value.split('.')
  const [feed, id] = parts
  if (parts.length !== 2 || (feed !== 'curated' && feed !== 'member')) return
  if (feed === 'curated' && bundled.test(id)) {
    const { builtIn } = await import('./templates')
    return builtIn.find((p) => p.id === id)
  }
  if (!uuid.test(id)) return
  const { publishedPrompt } = await import('./cloud')
  return publishedPrompt(feed === 'member' ? 'community_prompts' : 'prompts', id, signal)
}
