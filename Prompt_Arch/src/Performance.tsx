import { useState } from 'react'
import { Activity, ChevronDown, ChevronUp } from 'lucide-react'
import { privacySignal, reportingEnabled, setReporting } from './vitals'
import type { VitalCount } from './cloud'

const labels = {
  LCP: 'Loading speed',
  INP: 'Responsiveness',
  CLS: 'Layout stability',
}

function VitalBar({ row }: { row: VitalCount }) {
  const total = row.good + row.needs_improvement + row.poor
  if (!total) return null
  const good = (100 * row.good) / total
  const fair = (100 * row.needs_improvement) / total
  const fmt = new Intl.NumberFormat()
  return (
    <div className="vital">
      <div>
        <strong>
          {labels[row.metric]} <small>{row.metric}</small>
        </strong>
        <b>{Math.round(good)}% good</b>
      </div>
      <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
        <rect height="6" width={good} fill="var(--accent)" />
        <rect height="6" x={good} width={fair} fill="var(--fair)" />
        <rect height="6" x={good + fair} width={(100 * row.poor) / total} fill="var(--red)" />
      </svg>
      <p>
        Good {fmt.format(row.good)} · Needs work {fmt.format(row.needs_improvement)} · Poor{' '}
        {fmt.format(row.poor)}
      </p>
    </div>
  )
}

function Report() {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<VitalCount[]>()
  const [error, setError] = useState(false)
  async function load() {
    setRows(undefined)
    setError(false)
    try {
      const { readVitals } = await import('./cloud')
      setRows(await readVitals())
    } catch {
      setError(true)
    }
  }
  return (
    <>
      <button
        className="pref vital-toggle"
        aria-expanded={open}
        aria-controls="vital-report"
        onClick={() => {
          if (!open) void load()
          setOpen(!open)
        }}
      >
        <span>
          <Activity size={17} />
          Site performance
        </span>
        {open ? <ChevronUp /> : <ChevronDown />}
      </button>
      <section id="vital-report" hidden={!open} aria-label="Core Web Vitals">
        <p>Last 28 days · Opted-in browsers only</p>
        {error ? (
          <p role="alert">
            Could not load measurements.{' '}
            <button className="link" onClick={load}>
              Try again
            </button>
          </p>
        ) : !rows ? (
          <p role="status">Loading measurements…</p>
        ) : !rows.length ? (
          <p role="status">No measurements yet. Results appear after visitors choose to share ratings.</p>
        ) : (
          <>
            {rows.map((row) => (
              <VitalBar key={row.metric} row={row} />
            ))}
            <p>Counts show individual measurements. Each browser may report different metrics.</p>
          </>
        )}
      </section>
    </>
  )
}

export default function Performance({ admin }: { admin: boolean }) {
  const [enabled, setEnabled] = useState(reportingEnabled)
  const [error, setError] = useState(false)
  const blocked = privacySignal()
  return (
    <>
      <h3>Performance</h3>
      <label className="check">
        <input
          type="checkbox"
          aria-describedby="vital-help"
          disabled={blocked}
          checked={enabled && !blocked}
          onChange={(e) => {
            const next = e.target.checked
            try {
              setReporting(next)
              setEnabled(reportingEnabled())
              setError(false)
            } catch {
              setError(true)
            }
          }}
        />
        Share performance ratings from this browser
      </label>
      <p id="vital-help">
        {blocked
          ? 'Your browser privacy settings have turned off reporting.'
          : 'Starting on the next page load, share ratings for speed, responsiveness and layout stability. Reports exclude prompts, URLs and account details. Turn off anytime.'}
      </p>
      {error && <p role="alert">Could not save your preference. Check browser storage permissions.</p>}
      {admin && <Report />}
    </>
  )
}
