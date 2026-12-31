import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import { BookmarkPlus, RefreshCw, View, Clock3, Globe2, EyeOff, Trash2 } from 'lucide-react'
import { Library } from './Library'
import {
  browse,
  searchArchive,
  pageSize,
  moderate,
  canUnpublish,
  unpublish,
  canWithdraw,
  withdrawSubmission,
  type Account,
} from './cloud'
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
  reports: () => void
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
  reports,
  refresh,
  notice,
  ...filters
}: Props) {
  const [items, setItems] = useState<PublicPrompt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [review, setReview] = useState<{ p: PublicPrompt; approve: boolean }>()
  const [publication, setPublication] = useState<PublicPrompt>()
  const [withdrawal, setWithdrawal] = useState<PublicPrompt>()
  const [reload, setReload] = useState(0)
  const [offset, setOffset] = useState(0)
  const allowed = feeds.slice(0, account?.admin ? 5 : account ? 3 : 2)
  const active = allowed.includes(feed) ? feed : 'Curated'
  const pending = active === 'Review queue' || active === 'Legacy queue'
  const owner = active === 'My submissions' ? account?.id : undefined
  const table =
    active === 'Curated' ? 'prompts' : active === 'Legacy queue' ? 'prompt_suggestions' : 'community_prompts'
  const [combined, setCombined] = useState(true)
  const term = pending || owner ? '' : filters.query.trim()
  const scope = term && combined ? 'all' : active === 'Curated' ? 'prompts' : 'community_prompts'
  const publicFeed = !pending && !owner
  const kind = publicFeed ? filters.type : ''
  const sorting = publicFeed ? filters.sort : 'Newest first'
  const includeSamples = scope !== 'community_prompts' && !pending && !owner
  const fallback = !offset && !!error && includeSamples
  const visible = useMemo(() => {
    const curated = includeSamples
      ? builtIn.filter(
          (sample) => !items.some((p) => sample.title === p.title && sample.content === p.content),
        )
      : []
    return [...items, ...curated]
  }, [includeSamples, items])
  function update() {
    setOffset(0)
    setReload((r) => r + 1)
  }
  useEffect(() => {
    setOffset(0)
    if (!term) setCombined(true)
  }, [refresh, term, kind, sorting, scope])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    if (offset === 0) {
      setItems([])
      setMore(false)
    }
    const run = () => {
      const request = term
        ? searchArchive(term, kind, scope, sorting, offset, controller.signal)
        : browse(table, pending, offset, owner, controller.signal, kind, sorting)
      request
        .then(({ prompts: rows, more }) => {
          if (controller.signal.aborted) return
          setItems((prev) => {
            if (!offset) return rows
            const ids = new Set(prev.map((p) => p.source + p.id))
            return [...prev, ...rows.filter((row) => !ids.has(row.source + row.id))]
          })
          setMore(more)
        })
        .catch((err) => {
          if (!controller.signal.aborted) setError(err.message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }
    const timer = window.setTimeout(run, term && !offset ? 250 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [table, owner, pending, offset, reload, refresh, term, kind, scope, sorting])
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
              {term && (
                <button aria-pressed={combined} onClick={() => setCombined(true)}>
                  All public
                </button>
              )}
              {allowed.map((name) => (
                <button
                  key={name}
                  aria-pressed={active === name && !(term && combined)}
                  onClick={() => {
                    if (term && (name === 'Curated' || name === 'Community uploads')) {
                      setCombined(false)
                      setFeed(name)
                      return
                    }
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
                <>
                  <button className="secondary" onClick={bulk}>
                    Import public JSON
                  </button>
                  <button className="secondary" onClick={reports}>
                    Report queue
                  </button>
                </>
              )}
            </div>
            {term && !error && (
              <p className="submission-info" role="status">
                {loading && !offset
                  ? 'Searching published prompts…'
                  : combined
                    ? 'Results from Curated and Community uploads'
                    : 'Results from ' + active}
              </p>
            )}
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
                {term
                  ? 'More matching prompts are available below.'
                  : pending || owner
                    ? 'Search covers loaded submissions. Load more to expand your search.'
                    : 'More prompts are available below. Search, type filters and sorting cover all public pages.'}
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
              {term ? 'Finding matches…' : 'Loading archive…'}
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
              {account?.admin && canUnpublish(p) && (
                <button className="red" onClick={() => setPublication(p)}>
                  <EyeOff />
                  Unpublish
                </button>
              )}
              {owner && canWithdraw(p) && (
                <button className="red" onClick={() => setWithdrawal(p)}>
                  <Trash2 />
                  Withdraw
                </button>
              )}
            </>
          ),
          extra:
            term && combined
              ? (p) => (
                  <div className="submission-status">
                    {p.source === 'community_prompts' ? 'Community upload' : 'Curated'}
                  </div>
                )
              : owner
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
      {withdrawal && (
        <Confirm
          title="Withdraw submission?"
          label="Withdraw"
          danger
          body={
            'This permanently removes “' +
            withdrawal.title +
            '” from Community and My submissions. Its preview will be removed if no other entry uses it. Private copies will not change.'
          }
          close={() => setWithdrawal(undefined)}
          action={async () => {
            const message = await withdrawSubmission(withdrawal, account)
            setWithdrawal(undefined)
            notice(message)
            update()
          }}
        />
      )}
      {publication && (
        <Confirm
          title="Unpublish prompt?"
          label="Unpublish"
          danger
          body={
            '“' +
            publication.title +
            '” will be hidden from the public archive and its prompt link will stop opening. The entry and preview will be retained, and private copies will not change.' +
            (publication.mediaUrl.includes('/storage/v1/object/public/prompt-media/')
              ? ' Its legacy public preview URL will remain accessible.'
              : publication.mediaUrl
                ? ' Previously issued signed preview URLs may still work until they expire.'
                : '')
          }
          close={() => setPublication(undefined)}
          action={async () => {
            await unpublish(publication, account)
            setPublication(undefined)
            notice('Prompt unpublished')
            update()
          }}
        />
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
