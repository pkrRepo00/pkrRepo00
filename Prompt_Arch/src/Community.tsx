import { useEffect, useState, type ComponentProps } from 'react'
import { BookmarkPlus, RefreshCw, View } from 'lucide-react'
import { Library } from './Library'
import { browse, moderate, type Account } from './cloud'
import { type PublicPrompt } from './model'
import { builtIn } from './templates'
import { Confirm } from './dialogs'

const feeds = ['Curated', 'Community uploads', 'Review queue', 'Legacy queue']
const tables = ['prompts', 'community_prompts', 'community_prompts', 'prompt_suggestions'] as const
type Props = Pick<
  ComponentProps<typeof Library<PublicPrompt>>,
  'type' | 'filter' | 'list' | 'toggle' | 'sort' | 'order' | 'query' | 'search'
> & {
  account: Account | null
  open: (p: PublicPrompt) => void
  save: (p: PublicPrompt) => void
  bulk: () => void
  refresh: number
  notice: (s: string) => void
}
export default function Community({ account, open, save, bulk, refresh, notice, ...filters }: Props) {
  const [feed, setFeed] = useState(0)
  const [items, setItems] = useState<PublicPrompt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [review, setReview] = useState<{ p: PublicPrompt; approve: boolean }>()
  const [reload, setReload] = useState(0)
  const [offset, setOffset] = useState(0)
  const active = account?.admin ? feed : Math.min(feed, 1)
  const pending = active >= 2
  const fallback = !offset && !!error && active === 0
  const curated =
    active === 0
      ? builtIn.filter(
          (sample) => !items.some((p) => sample.title === p.title && sample.content === p.content),
        )
      : []
  const visible = [...items, ...curated]
  function update() {
    setOffset(0)
    setReload((r) => r + 1)
  }
  useEffect(() => {
    setOffset(0)
  }, [refresh])
  useEffect(() => {
    let live = true
    setLoading(true)
    setError('')
    if (offset === 0) {
      setItems([])
      setMore(false)
    }
    browse(tables[active], pending, offset)
      .then((rows) => {
        if (!live) return
        setItems((prev) =>
          offset ? [...prev, ...rows.filter((row) => !prev.some((p) => p.id === row.id))] : rows,
        )
        setMore(rows.length === 50)
      })
      .catch((err) => {
        if (live) setError(err.message)
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [active, pending, offset, reload, refresh])
  return (
    <>
      <Library
        {...filters}
        title="Community"
        prompts={visible}
        heading={
          <button className="icon" aria-label="Refresh archive" onClick={update}>
            <RefreshCw />
          </button>
        }
        before={
          <>
            <div className="feeds">
              {feeds.slice(0, account?.admin ? 4 : 2).map((name, i) => (
                <button
                  key={name}
                  aria-pressed={active === i}
                  onClick={() => {
                    setFeed(i)
                    filters.search('')
                    filters.filter('')
                    setOffset(0)
                  }}
                >
                  {name}
                </button>
              ))}
              {account?.admin && (
                <button className="secondary" onClick={bulk}>
                  Import public JSON
                </button>
              )}
            </div>
            {fallback && (
              <div className="feed-note">
                <p role="status">
                  The archive is offline. You can still browse and save these built-in prompts.
                </p>
                <button className="link" onClick={update}>
                  Try again
                </button>
              </div>
            )}
            {more && (
              <p className="feed-note">
                Search covers the {visible.length} loaded prompts. Load more below to expand your search.
              </p>
            )}
          </>
        }
        status={
          !offset && error && !fallback ? (
            <div className="empty">
              <h2>Community unavailable</h2>
              <p>{error}</p>
              <button className="secondary" onClick={update}>
                Try again
              </button>
            </div>
          ) : !offset && loading ? (
            <p className="empty" role="status">
              Loading archive…
            </p>
          ) : null
        }
        empty={
          <>
            <h2>{pending ? 'Queue clear' : 'No published prompts yet'}</h2>
            <p>
              {pending ? 'New suggestions will appear here.' : 'Submitted prompts appear after moderation.'}
            </p>
          </>
        }
        actions={{
          open,
          menu: (p) => (
            <>
              <button onClick={() => open(p)}>
                <View />
                View prompt
              </button>
              {!pending && (
                <button onClick={() => save(p)}>
                  <BookmarkPlus />
                  Save to library
                </button>
              )}
            </>
          ),
          extra: pending
            ? (p) => (
                <div className="review">
                  <button className="secondary" onClick={() => setReview({ p, approve: false })}>
                    Reject
                  </button>
                  <button className="primary" onClick={() => setReview({ p, approve: true })}>
                    Approve
                  </button>
                </div>
              )
            : undefined,
        }}
      />
      {more && !error && (
        <button className="secondary load" disabled={loading} onClick={() => setOffset(items.length)}>
          {loading ? 'Loading…' : 'Load more from archive'}
        </button>
      )}
      {!!offset && error && (
        <button className="secondary load" onClick={() => setReload((r) => r + 1)}>
          Retry loading more
        </button>
      )}
      {review && (
        <Confirm
          title={review.approve ? 'Publish prompt?' : 'Reject prompt?'}
          label={review.approve ? 'Publish' : 'Reject'}
          danger={!review.approve}
          body={
            review.p.title +
            (review.approve ? ' will become visible to everyone.' : ' will be removed from the review queue.')
          }
          close={() => setReview(undefined)}
          action={async () => {
            await moderate(review.p, review.approve)
            notice(review.approve ? 'Prompt published' : 'Prompt rejected')
            setReview(undefined)
            update()
          }}
        />
      )}
    </>
  )
}
