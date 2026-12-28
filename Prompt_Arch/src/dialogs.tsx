import { lazy, Suspense, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Check, ChevronRight, LogOut, Trash2 } from 'lucide-react'
import { backup, readLibrary, storageKey, mergeFiles, type Library, type Prompt } from './model'
import type { Account } from './cloud'
import { configured } from './config'
import { mediaKey, removeBlob, storeBlob } from './media'
import { Modal } from './ui'
const Performance = lazy(() => import('./Performance'))
type Close = { close: () => void }

export function Confirm({
  title,
  body,
  label,
  action,
  close,
  danger = false,
}: Close & {
  title: string
  body: string
  label: string
  action: () => void | Promise<void>
  danger?: boolean
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={title} close={close} locked={busy}>
      <div className="scrollable">
        <p>{body}</p>
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        <button className="secondary" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className={danger ? 'danger' : 'primary'}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await action()
            } catch (e) {
              setBusy(false)
              if (e instanceof Error) setError(e.message)
            }
          }}
        >
          {busy ? 'Working…' : label}
        </button>
      </footer>
    </Modal>
  )
}
export function CollectionForm({
  close,
  name = '',
  save,
}: Close & { name?: string; save: (value: string) => Promise<void> }) {
  const [value, setValue] = useState(name)
  const [error, setError] = useState('')
  return (
    <Modal title={name ? 'Rename collection' : 'New collection'} close={close}>
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          try {
            await save(value.trim())
          } catch (err) {
            if (err instanceof Error) setError(err.message)
          }
        }}
      >
        <div className="scrollable">
          <label>
            Collection name
            <input
              data-focus
              required
              value={value}
              maxLength={32}
              placeholder="e.g. Social campaigns"
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!value.trim()}>
            {name ? 'Save changes' : 'Create collection'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function transferDownload(content: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  link.download = 'prompt-arch-' + new Date().toISOString().slice(0, 10) + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
export function Transfer({
  owner,
  library,
  close,
  apply,
  adminPublish,
}: Close & {
  owner?: string
  library: Library
  apply: (lib: Library, message: string) => Promise<void>
  adminPublish?: (items: Prompt[]) => Promise<void>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [includeFiles, include] = useState(false)
  async function download() {
    setBusy(true)
    setError('')
    try {
      transferDownload(await backup(library, includeFiles))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare this backup.')
    } finally {
      setBusy(false)
    }
  }
  const [pending, setPending] = useState<Awaited<ReturnType<typeof mergeFiles>>>()
  async function previewGuest() {
    setBusy(true)
    setError('')
    setPending(undefined)
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) throw Error('No saved guest library in this browser.')
      const guest = readLibrary(raw)
      const prompts = guest.prompts.filter((p) => !p.starter)
      if (prompts.some((p) => p.mediaId.startsWith('personal:')))
        throw Error('Invalid guest preview reference.')
      const file = new File([await backup({ ...guest, prompts }, true)], 'guest.json')
      const result = await mergeFiles(library, [file])
      if (!result.count && result.library.categories.length === library.categories.length)
        throw Error('No new guest prompts or collections to import.')
      setPending(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to read guest library.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={adminPublish ? 'Import public prompts' : 'Import & export'} close={close} locked={busy}>
      <div className="scrollable">
        {adminPublish ? (
          <p>
            Publishing a JSON file adds every valid entry to the public curated archive. Only import material
            you have permission to share. Preview files and links are excluded.
          </p>
        ) : (
          <>
            <h3>Export library</h3>
            <p>Save prompts, favorites, collections and generation settings as JSON.</p>
            {library.prompts.some((p) => p.mediaId) && (
              <label className="check">
                <input type="checkbox" checked={includeFiles} onChange={(e) => include(e.target.checked)} />
                Include uploaded previews (48 MB total backup limit)
              </label>
            )}
            <button disabled={busy} className="secondary" onClick={download}>
              <ArrowDownToLine />
              Export JSON
            </button>
            <hr />
            <h3>Import prompts</h3>
            {owner && (
              <>
                <p>
                  Copy saved guest prompts and previews from this browser into your private account. Starter
                  examples are excluded. The originals stay on this device.
                </p>
                <button disabled={busy} className="secondary" onClick={previewGuest}>
                  Review browser prompts
                </button>
              </>
            )}
            <p>
              Merge JSON, Markdown, TXT or .prompt files. Existing prompts are kept. Identical titles and
              content are skipped.
            </p>
          </>
        )}
        <label className="secondary">
          <ArrowUpFromLine />
          Choose files
          <input
            type="file"
            className="sr"
            disabled={busy}
            multiple={!adminPublish}
            accept={adminPublish ? '.json' : '.json,.md,.txt,.prompt,.prompts'}
            onChange={async (e) => {
              const files = Array.from(e.target.files || [])
              e.target.value = ''
              if (!files.length) return
              setError('')
              setPending(undefined)
              setBusy(true)
              try {
                const result = await mergeFiles(
                  adminPublish ? { prompts: [], categories: [] } : library,
                  files,
                  !adminPublish,
                )
                if (
                  !result.count &&
                  result.library.categories.length === (adminPublish ? 0 : library.categories.length)
                )
                  throw Error('No new prompts or collections found. Check for duplicates or invalid files.')
                setPending(result)
              } catch (e) {
                if (e instanceof Error) setError(e.message)
              } finally {
                setBusy(false)
              }
            }}
          />
        </label>
        {pending && (
          <p role="status">
            {pending.count} {pending.count === 1 ? 'prompt' : 'prompts'} ready · {pending.attachments.size}{' '}
            {pending.attachments.size === 1 ? 'preview' : 'previews'} · {pending.skipped} skipped
          </p>
        )}
        {pending && pending.count > 0 && (
          <details>
            <summary>Review prompt titles</summary>
            <ul>
              {pending.library.prompts.slice(0, pending.count).map((prompt) => (
                <li key={prompt.id}>{prompt.title}</li>
              ))}
            </ul>
          </details>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        <button className="secondary" disabled={busy} onClick={close}>
          Close
        </button>
        <button
          className="primary"
          disabled={busy || !pending || (!!adminPublish && !pending.count)}
          onClick={async () => {
            if (!pending) return
            setBusy(true)
            try {
              if (adminPublish) await adminPublish(pending.library.prompts)
              else {
                const written: string[] = []
                try {
                  const ids = new Map<string, string>()
                  for (const [id, file] of pending.attachments) {
                    const key = owner ? mediaKey(owner) : id
                    await storeBlob(key, file)
                    written.push(key)
                    ids.set(id, key)
                  }
                  await apply(
                    {
                      ...pending.library,
                      prompts: pending.library.prompts.map((p) =>
                        ids.has(p.mediaId) ? { ...p, mediaId: ids.get(p.mediaId)! } : p,
                      ),
                    },
                    'Imported ' + pending.count + (pending.count === 1 ? ' prompt' : ' prompts'),
                  )
                } catch (e) {
                  if (!owner) await Promise.allSettled(written.map(removeBlob))
                  throw e
                }
              }
            } catch (e) {
              if (e instanceof Error) setError(e.message)
              setBusy(false)
            }
          }}
        >
          {busy ? 'Working…' : adminPublish ? 'Publish publicly' : 'Import'}
        </button>
      </footer>
    </Modal>
  )
}

export function Settings({
  admin,
  personal,
  close,
  theme,
  toggle,
  exampleCount,
  remove,
}: Close & {
  admin: boolean
  personal: boolean
  theme: string
  toggle: () => void
  exampleCount: number
  remove: () => void
}) {
  return (
    <Modal title="Settings" close={close}>
      <div className="scrollable">
        <button className="pref" onClick={toggle}>
          Appearance
          <span>
            {theme === 'light' ? 'Light' : 'Dark'}
            <ChevronRight />
          </span>
        </button>
        <hr />
        <h3>{personal ? 'My library' : 'Guest library'}</h3>
        <p>
          {personal
            ? 'Your prompts, favorites, collections and previews are private to your account. Refresh My library to see changes from another device. Only prompts you explicitly share can appear in Community.'
            : 'Guest prompts stay in this browser. Sign in for a private library across devices. You can choose to import guest prompts after signing in.'}
        </p>
        {!!exampleCount && (
          <button className="secondary" onClick={remove}>
            <Trash2 />
            Remove {exampleCount} starter prompts
          </button>
        )}
        <hr />
        {configured && (
          <Suspense fallback={<p role="status">Loading preferences…</p>}>
            <Performance admin={admin} />
            <hr />
          </Suspense>
        )}
        <h3>Keyboard shortcuts</h3>
        <div className="pref">
          Search <kbd>Ctrl / ⌘ K</kbd>
        </div>
        <div className="pref">
          New prompt <kbd>N</kbd>
        </div>
        <div className="pref">
          Save prompt <kbd>Ctrl / ⌘ Enter</kbd>
        </div>
        <div className="pref">
          Close dialog <kbd>Esc</kbd>
        </div>
      </div>
    </Modal>
  )
}

export function AccountDialog({
  close,
  account,
  done,
}: Close & { account: Account | null; done: (message: string) => void }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'recover'>('login')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const signup = mode === 'signup'
  const recover = mode === 'recover'
  const [email, setEmail] = useState('')
  function switchTo(next: typeof mode) {
    setMode(next)
    setError('')
    setSent(false)
  }
  async function auth(action: 'login' | 'signup' | 'google' | 'logout' | 'recover', data?: FormData) {
    setBusy(true)
    setError('')
    setSent(false)
    try {
      const { authenticate, requestRecovery } = await import('./cloud')
      if (action === 'recover') {
        await requestRecovery(email.trim())
        setSent(true)
        return
      }
      const signedIn = await authenticate(
        action,
        String(data?.get('email') || '').trim(),
        String(data?.get('password') || ''),
      )
      if (action === 'logout') done('Signed out')
      else if (signedIn) done('Signed in')
      else if (action === 'signup') setSent(true)
    } catch (e) {
      setError(
        e instanceof Error && !/fetch|network/i.test(e.message)
          ? e.message
          : 'Connection failed. Please try again later.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={account ? 'My account' : recover ? 'Reset password' : signup ? 'Create account' : 'Sign in'}
      close={close}
      locked={busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void auth(mode, new FormData(e.currentTarget))
        }}
      >
        <div className="scrollable">
          {!configured ? (
            <p role="alert">Supabase configuration is incomplete. Your guest library is still available.</p>
          ) : account ? (
            <>
              <p>
                {account.email}
                {account.admin ? ' · Administrator' : ''}
              </p>
              <p>
                Signing out closes your private library on this device. Guest prompts stay in this browser.
              </p>
              <button type="button" disabled={busy} className="secondary" onClick={() => auth('logout')}>
                <LogOut />
                Sign out
              </button>
            </>
          ) : recover ? (
            <>
              {sent ? (
                <p role="status">
                  If this email has an account, check your inbox for a reset link. Open it in this browser.
                </p>
              ) : (
                <>
                  <p>
                    Enter your email to get a password reset link. If you use Google, continue with Google
                    instead.
                  </p>
                  <label>
                    Email address
                    <input
                      autoFocus
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      maxLength={254}
                    />
                  </label>
                  <button className="primary full" disabled={busy}>
                    {busy ? 'Sending…' : 'Send reset link'}
                  </button>
                </>
              )}
              <button type="button" className="link" disabled={busy} onClick={() => switchTo('login')}>
                Back to sign in
              </button>
            </>
          ) : (
            <>
              <p>
                Access your private library on any device and save public prompts from Community. Guest
                prompts stay separate until you import them.
              </p>
              <button type="button" disabled={busy} className="secondary full" onClick={() => auth('google')}>
                Continue with Google
              </button>
              <div className="or">or</div>
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  data-focus
                  autoComplete="email"
                  maxLength={254}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  required
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  minLength={signup ? 15 : 1}
                  placeholder={signup ? 'At least 15 characters' : ''}
                />
              </label>
              {!signup && (
                <button className="link" type="button" disabled={busy} onClick={() => switchTo('recover')}>
                  Forgot password?
                </button>
              )}
              <button disabled={busy} className="primary full">
                {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in with email'}
              </button>
              <button
                type="button"
                disabled={busy}
                className="link"
                onClick={() => switchTo(signup ? 'login' : 'signup')}
              >
                {signup ? 'Already a member? Sign in' : 'New here? Create account'}
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {sent && !recover && (
            <p role="status">
              <Check />
              Check your email for a confirmation link. Open it in this browser.
            </p>
          )}
        </div>
      </form>
    </Modal>
  )
}

export function ResetPassword({ email, done }: { email: string; done: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  async function cancel() {
    if (saved) return done()
    setBusy(true)
    try {
      const { authenticate } = await import('./cloud')
      await authenticate('logout')
    } catch {
      setError('Could not sign out. Check your connection and try again.')
      setBusy(false)
    }
  }
  return (
    <Modal title={saved ? 'Password updated' : 'Choose a new password'} locked={busy} close={cancel}>
      {saved ? (
        <div className="scrollable">
          <p role="status">Your new password has been saved for {email}.</p>
          <button className="primary" onClick={done}>
            Open my library
          </button>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const password = String(data.get('password') || '')
            if (password !== data.get('repeat')) return setError('Passwords do not match.')
            setBusy(true)
            setError('')
            try {
              const { finishRecovery } = await import('./cloud')
              await finishRecovery(password)
              setSaved(true)
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Password update failed.')
            } finally {
              setBusy(false)
            }
          }}
        >
          <div className="scrollable">
            <p>Set a new password for {email}. Use at least 15 characters.</p>
            <label>
              New password
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={15}
                data-focus
              />
            </label>
            <label>
              Confirm password
              <input name="repeat" type="password" autoComplete="new-password" required minLength={15} />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="primary full">
              {busy ? 'Please wait…' : 'Update password'}
            </button>
            <button type="button" disabled={busy} className="link" onClick={cancel}>
              Cancel and sign out
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
