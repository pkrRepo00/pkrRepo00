import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import { BookmarkPlus, RefreshCw, View, Clock3, Globe2, EyeOff } from 'lucide-react'
import { Library } from './Library'
import { browse, pageSize, moderate, type Account } from './cloud'
import { type Feed, type PublicPrompt } from './model'
import { builtIn } from './templates'
import { Confirm } from './dialogs'

const feeds: Feed[] = ['Curated', 'Community uploads', 'My submissions', 'Review queue', 'Legacy queue']
function SubmissionStatus({ p }: { p: PublicPrompt }) {
  const [Icon, text] =
    p.status === 'published'
      ? ([Globe2, 'Published'] as const)
      : p.status === 'hidden'
        ? ([EyeOff, 'Not published'] as const)
        : ([Clock3, 'In review'] as const)
  return (
    <div className="submission-status" data-state={p.status}>
      <Icon size={15} />
      {text}
      <time dateTime={p.createdAt}>
        {new Date(p.createdAt).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}
      </time>
    </div>
  )
}
type Props = Pick<
  ComponentProps<typeof Library<PublicPrompt>>,
  'type' | 'filter' | 'list' | 'toggle' | 'sort' | 'order' | 'query' | 'search'
> & {
  feed: Feed
  setFeed: (f: Feed) => void
  account: Account | null
  open: (p: PublicPrompt) => void
  save: (p: PublicPrompt) => void
  bulk: () => void
  refresh: number
  notice: (s: string) => void
}
export default function Community({
  feed,
  setFeed,
  account,
  open,
  save,
  bulk,
  refresh,
  notice,
  ...filters
}: Props) {
  const [items, setItems] = useState<PublicPrompt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [review, setReview] = useState<{ p: PublicPrompt; approve: boolean }>()
  const [reload, setReload] = useState(0)
  const [offset, setOffset] = useState(0)
  const allowed = feeds.slice(0, account?.admin ? 5 : account ? 3 : 2)
  const active = allowed.includes(feed) ? feed : 'Curated'
  const pending = active === 'Review queue' || active === 'Legacy queue'
  const owner = active === 'My submissions' ? account?.id : undefined
  const table =
    active === 'Curated' ? 'prompts' : active === 'Legacy queue' ? 'prompt_suggestions' : 'community_prompts'
  const fallback = !offset && !!error && active === 'Curated'
  const visible = useMemo(() => {
    const curated =
      active === 'Curated'
        ? builtIn.filter(
            (sample) => !items.some((p) => sample.title === p.title && sample.content === p.content),
          )
        : []
    return [...items, ...curated]
  }, [active, items])
  function update() {
    setOffset(0)
    setReload((r) => r + 1)
  }
  useEffect(() => {
    setOffset(0)
  }, [refresh])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    if (offset === 0) {
      setItems([])
      setMore(false)
    }
    browse(table, pending, offset, owner, controller.signal)
      .then(({ prompts: rows, more }) => {
        if (controller.signal.aborted) return
        setItems((prev) => {
          if (!offset) return rows
          const ids = new Set(prev.map((p) => p.id))
          return [...prev, ...rows.filter((row) => !ids.has(row.id))]
        })
        setMore(more)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      controller.abort()
    }
  }, [table, owner, pending, offset, reload, refresh])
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
              {allowed.map((name) => (
                <button
                  key={name}
                  aria-pressed={active === name}
                  onClick={() => {
                    if (active === name) return
                    setItems([])
                    setLoading(true)
                    setFeed(name)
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
            {owner && (
              <p className="submission-info">
                Only published submissions appear in Community uploads.{' '}
                {account?.admin ? 'Your direct posts appear in Curated.' : 'Refresh to check for a decision.'}
              </p>
            )}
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
            <h2>{owner ? 'No submissions yet' : pending ? 'Queue clear' : 'No published prompts yet'}</h2>
            <p>
              {owner
                ? 'Prompts sent for review will appear here.'
                : pending
                  ? 'New suggestions will appear here.'
                  : 'Submitted prompts appear after moderation.'}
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
          extra: owner
            ? (p) => <SubmissionStatus p={p} />
            : pending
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
        <button className="secondary load" disabled={loading} onClick={() => setOffset(offset + pageSize)}>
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
