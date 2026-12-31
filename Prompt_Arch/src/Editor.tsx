import { useEffect, useState } from 'react'
import { Check, Globe2, LockKeyhole, HardDrive, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { normalize, settings, tags, types, unique, type Prompt, type Setting } from './model'
import { covers } from './starters'
import { templates, templateLabels, apply } from './templates'
import { formats, checkMedia } from './media'
import { Cover, Modal } from './ui'

export type Mode = 'create' | 'edit' | 'duplicate' | 'submit' | 'publish'
export type Draft = { item: Prompt; mode: Mode }
type Props = Draft & {
  personal: boolean
  categories: string[]
  close: () => void
  save: (p: Prompt, file: File | null) => Promise<void>
}
const imageTags = [
  'photorealistic',
  'editorial',
  'portrait',
  'product-shot',
  'macro',
  'anime',
  'concept-art',
  'film-grain',
  'lighting',
]
const videoTags = [
  'cinematic',
  'slow-motion',
  'tracking-shot',
  'dolly-in',
  'handheld',
  'wide-shot',
  'close-up',
  'timelapse',
  'loop',
]
const names = {
  create: 'New prompt',
  edit: 'Edit prompt',
  duplicate: 'Duplicate prompt',
  submit: 'Share with community',
  publish: 'Publish to curated archive',
}

export default function Editor({ personal, item, mode, categories, close, save }: Props) {
  const [p, set] = useState(item)
  const [rawTags, setTags] = useState(p.tags.join(', '))
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [discard, askDiscard] = useState(false)
  const [newCategory, setNewCategory] = useState('')
  const [template, setTemplate] = useState('')
  const cloud = mode === 'submit' || mode === 'publish'
  const video = p.promptType.includes('Video')
  const visual = video || p.promptType === 'Image'
  const availableTemplates = Object.entries(templateLabels).filter(
    ([key]) => templates[key]?.type === p.promptType,
  )
  const dirty = Boolean(
    file ||
    newCategory ||
    rawTags !== item.tags.join(', ') ||
    (Object.keys(item) as (keyof Prompt)[]).some((key) => p[key] !== item[key]),
  )
  useEffect(() => {
    if (!dirty && !busy) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])
  function cancel() {
    if (dirty) askDiscard(true)
    else close()
  }
  function applyTemplate(key: string) {
    const t = templates[key]
    if (!t) return
    set({ ...p, ...apply(t), tags: tags(t.tags) })
    setTags(t.tags)
    setTemplate('')
  }
  function setting(key: Setting, placeholder: string, max?: number) {
    return (
      <label>
        {settings[key]}
        <input
          type={max ? 'number' : 'text'}
          min={0}
          step={key === 'durationSeconds' ? '0.1' : '1'}
          max={max}
          maxLength={160}
          placeholder={placeholder}
          value={p[key]}
          onChange={(e) => set({ ...p, [key]: e.target.value })}
        />
      </label>
    )
  }
  const choices = unique([...categories, 'Uncategorized', p.category])
  const suggested = video ? videoTags : imageTags
  return (
    <Modal title={names[mode]} close={cancel} wide locked={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || discard) return
          if (!p.title.trim() || !p.content.trim()) {
            setError('A title and prompt text are required.')
            return
          }
          if (!p.category && !newCategory.trim()) {
            setError('Name your collection.')
            return
          }
          if (
            tags(rawTags).length !== unique(rawTags.split(',').map((t) => t.trim())).length ||
            rawTags.split(',').some((t) => t.trim().length > 40)
          ) {
            setError('Use up to 20 tags of at most 40 characters each.')
            return
          }
          setBusy(true)
          setError('')
          const cat = p.category || newCategory.trim()
          try {
            await save(
              normalize({
                ...p,
                category: choices.find((c) => c.toLowerCase() === cat.toLowerCase()) || cat,
                tags: tags(rawTags),
                starter: false,
                updatedAt: new Date().toISOString(),
              }),
              file,
            )
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to save prompt.')
            setBusy(false)
          }
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') e.currentTarget.requestSubmit()
        }}
      >
        <div className="scrollable">
          <div className="split">
            <label>
              Prompt type
              <select
                value={p.promptType}
                onChange={(e) => {
                  setTemplate('')
                  set({ ...p, promptType: e.target.value })
                }}
              >
                {unique([...types, p.promptType]).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {availableTemplates.length > 0 && (
              <label>
                Start from a template
                <select
                  value={template}
                  onChange={(e) => {
                    const key = e.target.value
                    if (
                      !key ||
                      p.content ||
                      rawTags ||
                      p.modelName ||
                      p.negativePrompt ||
                      p.aspectRatio ||
                      p.style ||
                      p.seed ||
                      p.cameraMovement ||
                      p.resolution ||
                      p.fps ||
                      p.durationSeconds
                    )
                      setTemplate(key)
                    else applyTemplate(key)
                  }}
                >
                  <option value="">Choose template…</option>
                  {availableTemplates.map(([key, t]) => (
                    <option key={key} value={key}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!visual &&
              availableTemplates.length === 0 &&
              setting('modelName', 'Model or tool name (optional)')}
          </div>
          {!visual && availableTemplates.length > 0 && setting('modelName', 'Model or tool name (optional)')}
          {template && (
            <div className="confirm-row">
              <p>Replace the prompt text, tags and generation settings?</p>
              <button type="button" onClick={() => setTemplate('')}>
                Cancel
              </button>
              <button type="button" className="secondary" onClick={() => applyTemplate(template)}>
                Replace
              </button>
            </div>
          )}
          <label>
            Title
            <input
              required
              data-focus
              maxLength={120}
              value={p.title}
              onChange={(e) => set({ ...p, title: e.target.value })}
              placeholder="Give your prompt a name"
            />
          </label>
          <label>
            <span>
              Prompt <small>{p.content.length.toLocaleString()} characters</small>
            </span>
            <textarea
              required
              rows={6}
              maxLength={cloud ? 50000 : undefined}
              value={p.content}
              onChange={(e) => set({ ...p, content: e.target.value })}
              placeholder="Write your prompt here. Use {{topic}} for a reusable field."
            />
          </label>
          <div className="split">
            <label>
              Collection
              <select value={p.category} onChange={(e) => set({ ...p, category: e.target.value })}>
                {choices.map((c) => (
                  <option key={c}>{c}</option>
                ))}
                {!cloud && <option value="">+ New collection</option>}
              </select>
            </label>
            <label>
              Tags
              <input
                value={rawTags}
                maxLength={840}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Separate with commas"
              />
            </label>
          </div>
          {!p.category && (
            <label>
              New collection name
              <input
                maxLength={32}
                required
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
              />
            </label>
          )}
          {visual && (
            <div className="tags suggestions">
              {suggested
                .filter((t) => !tags(rawTags).includes(t))
                .slice(0, 5)
                .map((t) => (
                  <button type="button" key={t} onClick={() => setTags([...tags(rawTags), t].join(', '))}>
                    <Plus />
                    {t}
                  </button>
                ))}
            </div>
          )}
          {visual && (
            <details open>
              <summary>Model & generation settings</summary>
              <div className="split">
                {setting('modelName', 'Model or tool name')}
                {setting('aspectRatio', '16:9')}
                {setting('resolution', '4K')}
                {setting('style', 'Editorial photography')}
                {video && setting('durationSeconds', 'Seconds', 3600)}
                {video && setting('fps', 'Frames per second', 1000)}
                {setting('cameraMovement', 'Slow pan')}
                {setting('seed', '--seed 123')}
              </div>
              <label>
                Negative prompt
                <textarea
                  value={p.negativePrompt}
                  rows={2}
                  maxLength={10000}
                  placeholder="What to avoid"
                  onChange={(e) => set({ ...p, negativePrompt: e.target.value })}
                />
              </label>
            </details>
          )}
          {visual && (
            <details open={!!(item.cover || item.mediaId)}>
              <summary>{cloud ? 'Public preview' : 'Cover image or video'}</summary>
              {cloud ? (
                <p>
                  A preview becomes public with the prompt. Moderators can see submissions during review.
                  Never include private data.
                </p>
              ) : (
                <div className="covers">
                  {covers.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={'Use ' + c + ' cover'}
                      aria-pressed={p.cover === c}
                      onClick={() => {
                        setFile(null)
                        set({ ...p, mediaId: '', mediaType: '', cover: c })
                      }}
                    >
                      <img loading="lazy" src={'/covers/' + c + '.webp'} alt="" />
                      {c === p.cover && <Check />}
                    </button>
                  ))}
                </div>
              )}
              {(p.mediaId || file) && (
                <div className="full-preview">
                  <Cover p={p} file={file} detail />
                </div>
              )}
              <div className="preview-actions">
                <label className="secondary">
                  <ImagePlus />
                  Upload preview
                  <input
                    className="sr"
                    type="file"
                    accept={formats.join(',')}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (!f) return
                      try {
                        checkMedia(f, cloud)
                        setFile(f)
                        set({ ...p, mediaId: '', mediaType: f.type, cover: '' })
                        setError('')
                      } catch (err) {
                        if (err instanceof Error) setError(err.message)
                      }
                    }}
                  />
                </label>
                {(p.mediaId || file || p.cover) && (
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => {
                      setFile(null)
                      set({ ...p, mediaId: '', mediaType: '', cover: '' })
                    }}
                  >
                    <Trash2 />
                    Remove
                  </button>
                )}
              </div>
              <p>
                {cloud
                  ? 'Images or video up to 25 MB.'
                  : personal
                    ? 'Private to your account. Images up to 5 MB or video up to 20 MB.'
                    : 'Images up to 5 MB or video up to 20 MB. Uploads stay on this device.'}
              </p>
            </details>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          {discard ? (
            <>
              <strong>Discard changes?</strong>
              <button type="button" className="secondary" onClick={() => askDiscard(false)}>
                Keep editing
              </button>
              <button type="button" className="danger" onClick={close}>
                Discard
              </button>
            </>
          ) : (
            <>
              <span className="storage-note">
                {cloud ? <Globe2 /> : personal ? <LockKeyhole /> : <HardDrive />}
                {cloud
                  ? mode === 'publish'
                    ? 'Public immediately'
                    : 'Reviewed before publishing'
                  : personal
                    ? 'Private to your account'
                    : 'On this device'}
              </span>
              <button disabled={busy} type="button" className="secondary" onClick={cancel}>
                Cancel
              </button>
              <button className="primary" disabled={busy || !!template}>
                {busy
                  ? 'Saving…'
                  : mode === 'edit'
                    ? 'Save changes'
                    : mode === 'publish'
                      ? 'Publish prompt'
                      : mode === 'submit'
                        ? 'Send for review'
                        : 'Save prompt'}
              </button>
            </>
          )}
        </footer>
      </form>
    </Modal>
  )
}
