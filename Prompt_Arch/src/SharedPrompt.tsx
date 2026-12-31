import { useEffect, useState } from 'react'
import { BookmarkPlus } from 'lucide-react'
import type { PublicPrompt } from './model'
import { resolveLink } from './links'
import { Details, Modal } from './ui'

type Props = {
  value: string
  close: () => void
  save: (p: PublicPrompt) => void
  blocked: boolean
  report: (p: PublicPrompt) => void
}
export default function SharedPrompt({ value, close, save, blocked, report }: Props) {
  const [item, setItem] = useState<PublicPrompt>()
  const [state, setState] = useState<'loading' | 'missing' | 'offline'>('loading')
  useEffect(() => {
    if (state !== 'loading') return
    const controller = new AbortController()
    resolveLink(value, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        if (result) setItem(result)
        else setState('missing')
      })
      .catch(() => {
        if (!controller.signal.aborted) setState('offline')
      })
    return () => controller.abort()
  }, [value, state])
  if (item)
    return (
      <Details
        p={item}
        close={close}
        report={report}
        actions={
          <button className="secondary" disabled={blocked} onClick={() => save(item)}>
            <BookmarkPlus />
            Save to library
          </button>
        }
      />
    )
  return (
    <Modal title="Shared prompt" close={close}>
      <div className="scrollable">
        <p role="status">
          {state === 'loading'
            ? 'Opening public prompt…'
            : state === 'missing'
              ? 'This prompt is unavailable or no longer public.'
              : 'Could not reach Community. Check your connection and try again.'}
        </p>
      </div>
      <footer>
        <button className="secondary" onClick={close}>
          Browse Community
        </button>
        {state === 'offline' && (
          <button className="primary" onClick={() => setState('loading')}>
            Try again
          </button>
        )}
      </footer>
    </Modal>
  )
}
