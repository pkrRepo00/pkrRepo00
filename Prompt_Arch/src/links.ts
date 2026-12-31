import type { PublicPrompt } from './model'

import { archiveId, bundledId, publicPath, validPublicRef } from './publicPaths'
export function publicLink(prompt: PublicPrompt) {
  if (prompt.status !== 'published' || prompt.source === 'prompt_suggestions') return ''
  const feed = prompt.source === 'prompts' ? 'curated' : 'member'
  if (!validPublicRef(feed, prompt.id)) return ''
  return new URL(publicPath(feed, prompt.id), location.origin).href
}

export async function resolveLink(value: string, signal: AbortSignal) {
  const parts = value.split('.')
  const [feed, id] = parts
  if (parts.length !== 2 || (feed !== 'curated' && feed !== 'member')) return
  if (feed === 'curated' && bundledId.test(id)) {
    const { builtIn } = await import('./templates')
    return builtIn.find((p) => p.id === id)
  }
  if (!archiveId.test(id)) return
  const { publishedPrompt } = await import('./cloud')
  return publishedPrompt(feed === 'member' ? 'community_prompts' : 'prompts', id, signal)
}
