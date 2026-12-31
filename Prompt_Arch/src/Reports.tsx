import { useEffect, useState } from 'react'
import { Flag, RefreshCw } from 'lucide-react'
import {
  reportReasons,
  reportPrompt,
  readReports,
  reviewReport,
  pageSize,
  type Account,
  type ReportReason,
  type PromptReport,
} from './cloud'
import { type PublicPrompt } from './model'
import { publicPath } from './publicPaths'
import { Modal } from './ui'
import { Confirm } from './dialogs'

export function ReportForm({
  item,
  account,
  close,
  done,
}: {
  item: PublicPrompt
  account: Account | null
  close: () => void
  done: () => void
}) {
  const [reason, setReason] = useState<ReportReason | ''>('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  if (sent)
    return (
      <Modal title="Report submitted" close={done}>
        <div className="scrollable">
          <p role="status">Moderators can now review your report.</p>
        </div>
        <footer>
          <button className="primary" onClick={done}>
            Done
          </button>
        </footer>
      </Modal>
    )
  return (
    <Modal title="Report prompt" close={close} locked={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!reason || busy) return
          setBusy(true)
          setError('')
          try {
            await reportPrompt(item, reason, details, account)
            setSent(true)
            setBusy(false)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not send report.')
            setBusy(false)
          }
        }}
      >
        <div className="scrollable">
          <p>
            Report “{item.title}” to the moderators. Do not include private prompts or personal information.
          </p>
          <label>
            Reason
            <select
              required
              data-focus
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason | '')}
            >
              <option value="">Choose a reason</option>
              {Object.entries(reportReasons).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Optional details
            <textarea rows={3} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button className="secondary" type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!reason || busy}>
            <Flag />
            {busy ? 'Sending…' : 'Submit report'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export default function ReportQueue({
  account,
  close,
  changed,
}: {
  account: Account | null
  close: () => void
  changed: (message: string) => void
}) {
  const [reports, setReports] = useState<PromptReport[]>([])
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [review, setReview] = useState<{ report: PromptReport; decision: 'dismiss' | 'unpublish' }>()
  function refresh() {
    setOffset(0)
    setRevision((value) => value + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    if (!offset) {
      setReports([])
      setMore(false)
    }
    readReports(offset, account, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setReports((old) =>
          offset
            ? [...old, ...result.reports.filter((item) => !old.some((p) => p.id === item.id))]
            : result.reports,
        )
        setMore(result.more)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [offset, revision, account])
  if (review)
    return (
      <Confirm
        title={review.decision === 'unpublish' ? 'Unpublish reported prompt?' : 'Dismiss report?'}
        label={review.decision === 'unpublish' ? 'Unpublish' : 'Dismiss'}
        danger={review.decision === 'unpublish'}
        body={
          review.decision === 'unpublish'
            ? 'Hide this prompt from public browsing and resolve its open reports. The record and previews will be retained; private copies will not change.'
            : 'Mark this report reviewed without changing the prompt.'
        }
        close={() => setReview(undefined)}
        action={async () => {
          await reviewReport(review.report, review.decision, account)
          changed(
            review.decision === 'unpublish' ? 'Public prompt hidden; reports resolved' : 'Report dismissed',
          )
          setReview(undefined)
          refresh()
        }}
      />
    )
  return (
    <Modal title="Report queue" close={close} wide>
      <div className="scrollable">
        <button className="secondary" disabled={loading} onClick={refresh}>
          <RefreshCw /> Refresh reports
        </button>
        {loading && !reports.length && <p role="status">Loading reports…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && !reports.length && <p>No open reports.</p>}
        {reports.map((report) => (
          <section className="field-group" key={report.id}>
            <h3>{reportReasons[report.reason]}</h3>
            <p>
              {report.source === 'prompts' ? 'Curated prompt' : 'Community upload'} ·{' '}
              {new Date(report.created_at).toLocaleDateString()}
            </p>
            {report.details && <p>{report.details}</p>}
            <a
              className="link"
              href={publicPath(report.source === 'prompts' ? 'curated' : 'member', report.prompt_id)}
              target="_blank"
              rel="noopener noreferrer"
            >
              View public prompt
            </a>
            <div className="review">
              <button className="secondary" onClick={() => setReview({ report, decision: 'dismiss' })}>
                Dismiss
              </button>
              <button className="danger" onClick={() => setReview({ report, decision: 'unpublish' })}>
                Unpublish
              </button>
            </div>
          </section>
        ))}
        {more && (
          <button className="secondary" disabled={loading} onClick={() => setOffset(offset + pageSize)}>
            Load more reports
          </button>
        )}
      </div>
      <footer>
        <button className="secondary" onClick={close}>
          Close
        </button>
      </footer>
    </Modal>
  )
}
