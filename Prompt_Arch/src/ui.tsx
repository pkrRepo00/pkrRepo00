import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  AudioLines,
  Bot,
  BriefcaseBusiness,
  Check,
  CodeXml,
  Copy,
  FileText,
  Flag,
  Image as Picture,
  Link2,
  Microscope,
  Type,
  Video,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react'
import { type Prompt, type PublicPrompt, clipboard, fill, fieldNames, settingsList } from './model'
import { publicLink } from './links'
import { isPublishedArchiveEntry } from './publicPaths'
import { getBlob } from './media'

export const icons: Record<string, LucideIcon> = {
  Text: Type,
  Image: Picture,
  Video,
  'Image-to-Video': Video,
  Audio: AudioLines,
  'AI Agent': Bot,
  Code: CodeXml,
  Research: Microscope,
  Workflow,
  Business: BriefcaseBusiness,
}
export function TypeIcon({ type }: { type: string }) {
  const Icon = Object.hasOwn(icons, type) ? icons[type] : FileText
  return <Icon aria-hidden size={15} />
}

export function Modal({
  title,
  close,
  children,
  wide = false,
  locked = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  locked?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={dialog}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !locked) close()
      }}
    >
      <div className="modal-inner">
        <header>
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon" aria-label="Close dialog" disabled={locked} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Popover({
  button,
  label,
  children,
  className = '',
  align = 'right',
}: {
  button: ReactNode
  label: string
  children: ReactNode
  className?: string
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const [up, setUp] = useState(false)
  useEffect(() => {
    if (!open) return
    function dismiss(e: Event) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div className="popover" ref={ref}>
      <button
        className={className}
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => {
          const rect = ref.current!.getBoundingClientRect()
          setUp(rect.bottom > window.innerHeight - 260 && rect.top > 260)
          setOpen(!open)
        }}
      >
        {button}
      </button>
      {open && (
        <div className={'options ' + align + (up ? ' up' : '')} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  )
}

function useBlob(mediaId: string, file?: File | null) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    let src = ''
    setUrl('')
    if (file || mediaId) {
      void (file ? Promise.resolve(file) : getBlob(mediaId, controller.signal))
        .then((blob) => {
          if (!controller.signal.aborted && blob) {
            src = URL.createObjectURL(blob)
            setUrl(src)
          }
        })
        .catch(() => {})
    }
    return () => {
      controller.abort()
      if (src) URL.revokeObjectURL(src)
    }
  }, [mediaId, file])
  return url
}
export function Cover({ p, detail = false, file }: { p: Prompt; detail?: boolean; file?: File | null }) {
  const placeholder = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const waiting = !!p.mediaId && !detail && !file && !near && typeof IntersectionObserver === 'function'
  useEffect(() => {
    if (!waiting || !placeholder.current) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true)
      },
      { rootMargin: '240px 0px' },
    )
    observer.observe(placeholder.current)
    return () => observer.disconnect()
  }, [waiting])
  const blob = useBlob(waiting ? '' : p.mediaId, file)
  const src =
    blob ||
    ('mediaUrl' in p ? (p as PublicPrompt).mediaUrl : '') ||
    (p.cover ? '/covers/' + p.cover + '.webp' : '')
  const [failed, setFailed] = useState('')
  if (waiting || !src || src === failed)
    return (
      <div ref={placeholder} className="no-cover">
        <TypeIcon type={p.promptType} />
        {detail && p.mediaId && <span>Preview unavailable</span>}
      </div>
    )
  return (file?.type || p.mediaType).startsWith('video/') && !src.startsWith('/covers/') ? (
    <video
      src={src}
      preload="metadata"
      controls={detail}
      muted={!detail}
      playsInline
      onError={() => setFailed(src)}
      aria-label="Video preview"
    />
  ) : (
    <img
      src={src}
      alt=""
      loading={detail ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(src)}
    />
  )
}

export async function writeText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const el = document.createElement('textarea')
    el.className = 'clipboard'
    el.value = text
    const prev = document.activeElement
    try {
      ;(document.querySelector('dialog[open]') ?? document.body).append(el)
      el.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      el.remove()
      if (prev instanceof HTMLElement) prev.focus()
    }
  }
}
export function CopyButton({
  text,
  compact = false,
  onCopy,
}: {
  text: string
  compact?: boolean
  onCopy?: () => void
}) {
  const [result, setResult] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setResult(''), 2300)
    return () => clearTimeout(id)
  }, [result])
  return (
    <button
      className={compact ? 'copy' : 'primary'}
      aria-label={result || 'Copy prompt'}
      type="button"
      onClick={async () => {
        const ok = await writeText(text)
        setResult(ok ? 'Copied' : 'Copy failed')
        if (ok) onCopy?.()
      }}
    >
      {result === 'Copied' ? <Check /> : <Copy />}
      <span aria-live="polite">{result || (compact ? 'Copy' : 'Copy prompt')}</span>
    </button>
  )
}
export function Details({
  p,
  close,
  actions,
  report,
}: {
  p: Prompt
  close: () => void
  actions: ReactNode
  report?: (item: PublicPrompt) => void
}) {
  const [fields, setFields] = useState<Record<string, string>>({})
  const [include, setInclude] = useState(true)
  const link = 'source' in p ? publicLink(p as PublicPrompt) : ''
  const [linkNotice, setLinkNotice] = useState('')
  const variables = fieldNames(p.content)
  const meta = settingsList(p)
  return (
    <Modal title={p.title} close={close} wide>
      <div className="scrollable">
        <div className="byline">
          <TypeIcon type={p.promptType} />
          {p.promptType} · {p.category} · {new Date(p.updatedAt).toLocaleDateString()}
        </div>
        {link && (
          <div className="public-link">
            <button
              className="link"
              onClick={async () =>
                setLinkNotice((await writeText(link)) ? 'Link copied' : 'Could not copy link')
              }
            >
              <Link2 size={16} />
              Copy public link
            </button>
            <span role="status">{linkNotice}</span>
            {report && 'source' in p && isPublishedArchiveEntry(p as PublicPrompt) && (
              <button className="link" onClick={() => report(p as PublicPrompt)}>
                <Flag size={16} />
                Report prompt
              </button>
            )}
          </div>
        )}
        {p.mediaId || p.cover || ('mediaUrl' in p && p.mediaUrl) ? (
          <div className="full-preview">
            <Cover p={p} detail />
          </div>
        ) : null}
        {!!variables.length && (
          <div className="field-group">
            <h3>Fill in variables</h3>
            <p>Leave a field blank to keep its placeholder. Values apply to this copy only.</p>
            {variables.map((name) => (
              <label key={name}>
                {name}
                <textarea
                  rows={2}
                  value={Object.hasOwn(fields, name) ? fields[name] : ''}
                  onChange={(e) => setFields({ ...fields, [name]: e.target.value })}
                />
              </label>
            ))}
          </div>
        )}
        <pre className="body-text">{fill(p.content, fields)}</pre>
        {(!!meta.length || p.negativePrompt) && (
          <>
            <label className="check">
              <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
              Include generation settings when copying
            </label>
            <dl>
              {[...meta, ...(p.negativePrompt ? [['Negative prompt', p.negativePrompt]] : [])].map(
                ([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ),
              )}
            </dl>
          </>
        )}
        <div className="tags">
          {p.tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      </div>
      <footer>
        {actions}
        <CopyButton text={clipboard(p, fields, include)} />
      </footer>
    </Modal>
  )
}
