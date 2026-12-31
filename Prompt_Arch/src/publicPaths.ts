import type { PublicPrompt } from './model.ts'

export type PublicFeed = 'curated' | 'member'

export const archiveId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export const bundledId = /^(?:example-[a-z]+|[a-z][a-z0-9]*)$/

export function validPublicRef(feed: string, id: string): feed is PublicFeed {
  return (
    (feed === 'curated' || feed === 'member') &&
    (archiveId.test(id) || (feed === 'curated' && bundledId.test(id)))
  )
}

export function publicPath(feed: PublicFeed, id: string) {
  return '/p/' + feed + '/' + id
}

export function publicReference(pathname: string, search: string) {
  const match = pathname.match(/^\/p\/([^/]+)\/([^/]+)\/?$/)
  return match ? match[1] + '.' + match[2] : new URLSearchParams(search).get('prompt')
}

export function isPublishedArchiveEntry(
  item: PublicPrompt,
): item is PublicPrompt & { source: 'prompts' | 'community_prompts' } {
  return (
    item.status === 'published' &&
    (item.source === 'prompts' || item.source === 'community_prompts') &&
    archiveId.test(item.id)
  )
}
