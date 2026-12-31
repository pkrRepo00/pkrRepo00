import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookmarkPlus,
  CopyPlus,
  Ellipsis,
  Globe2,
  LockKeyhole,
  RefreshCw,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import { Library, Sidebar, Topbar } from './Library'
import {
  ResetPassword,
  AccountDialog,
  CollectionForm,
  Confirm,
  Settings,
  Transfer,
  transferDownload,
} from './dialogs'
import { Details, Popover } from './ui'
import {
  withCategories,
  normalize,
  storageKey,
  type Library as Data,
  type Prompt,
  type PublicPrompt,
  type Sort,
  type View,
  type Feed,
} from './model'
import { beginMonitoring } from './vitals'
import { useLibrary } from './useLibrary'
import { publicReference } from './publicPaths'
import { mediaKey, getBlob, removeBlob, storeBlob } from './media'
import { configured, url } from './config'
import type { Account } from './cloud'
import type { Draft, Mode } from './Editor'
import '@fontsource-variable/geist'
import './styles.css'
const Editor = lazy(() => import('./Editor'))
const SharedPrompt = lazy(() => import('./SharedPrompt'))
const Community = lazy(() => import('./Community'))
const ReportQueue = lazy(() => import('./Reports'))
const ReportForm = lazy(() => import('./Reports').then((m) => ({ default: m.ReportForm })))

function pref(key: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem('pa-' + key, value)
    return localStorage.getItem('pa-' + key)
  } catch {
    return null
  }
}
function hasSession() {
  try {
    return (
      !!localStorage.getItem('sb-' + new URL(url).hostname.split('.')[0] + '-auth-token') ||
      new URLSearchParams(location.search).has('code')
    )
  } catch {
    return false
  }
}
type Panel =
  | 'settings'
  | 'account'
  | 'transfer'
  | 'bulk'
  | 'collection'
  | 'rename'
  | 'remove'
  | 'clear'
  | 'delete'
  | 'shared'
  | 'details'
  | 'report'
  | 'reportQueue'
  | 'edit'
function Root() {
  const [account, setAccount] = useState<Account | null | undefined>(() => (hasSession() ? undefined : null))
  const [connect, setConnect] = useState(hasSession)
  const [recovery, setRecovery] = useState<string>()
  const [authMessage, warn] = useState('')
  useEffect(() => {
    const current = new URL(location.href)
    if (!current.searchParams.has('error') && !new URLSearchParams(current.hash.slice(1)).has('error')) return
    warn('This sign-in or reset link is invalid or expired. Please try again.')
    for (const key of ['error', 'error_code', 'error_description']) current.searchParams.delete(key)
    current.hash = ''
    history.replaceState(history.state, '', current)
  }, [])
  useEffect(() => {
    if (!connect || !configured) return
    let live = true,
      stop: (() => void) | undefined
    import('./cloud')
      .then((api) => {
        if (live) stop = api.subscribe(setAccount, warn, setRecovery)
      })
      .catch(() => {
        warn('Sign-in service unavailable.')
        setAccount(null)
      })
    return () => {
      live = false
      stop?.()
    }
  }, [connect])
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key?.endsWith('-auth-token') && hasSession()) setConnect(true)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  if (account && recovery === account.id)
    return <ResetPassword email={account.email} done={() => setRecovery(undefined)} />
  if (account === undefined && configured)
    return (
      <main className="empty" role="status">
        Opening your library…
      </main>
    )
  return (
    <>
      {authMessage && (
        <button className="banner" onClick={() => warn('')}>
          {authMessage} ×
        </button>
      )}
      <App key={account?.id || 'guest'} account={account ?? null} connect={() => setConnect(true)} />
    </>
  )
}

function App({ account, connect }: { account: Account | null; connect: () => void }) {
  const { initial, data, commit, loading, error, saving, reload } = useLibrary(account?.id)
  const [link] = useState(() => publicReference(location.pathname, location.search))
  const [feed, setFeed] = useState<Feed>(link?.startsWith('member.') ? 'Community uploads' : 'Curated')
  const [view, setView] = useState<View>(link !== null ? 'Community' : 'All prompts')
  const [category, setCategory] = useState('')
  const [query, search] = useState('')
  const [type, filter] = useState('')
  const [sort, order] = useState<Sort>('Last edited')
  const [list, setList] = useState(() => pref('view') === 'list')
  const [theme, setTheme] = useState(() => (pref('theme') === 'light' ? 'light' : 'dark'))
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [panel, setPanel] = useState<Panel | undefined>(link !== null ? 'shared' : undefined)
  const [draft, setDraft] = useState<Draft>()
  const [selected, select] = useState<Prompt | PublicPrompt>()
  const [reportFrom, setReportFrom] = useState<'shared' | 'details'>('details')
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [stale, setStale] = useState(false)
  const cloud = view === 'Community'
  const { prompts, categories } = data
  const active = category
    ? prompts.filter((p) => p.category === category)
    : view === 'Favorites'
      ? prompts.filter((p) => p.favorite)
      : view === 'Recent'
        ? prompts.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10)
        : prompts
  const starterCount = prompts.filter((p) => p.starter).length

  const toggleDrawer = useCallback(() => setDrawer((d) => !d), [])
  function toggleTheme() {
    const value = theme === 'light' ? 'dark' : 'light'
    setTheme(value)
    pref('theme', value)
  }
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', theme === 'dark' ? '#101113' : '#f6f7f8')
  }, [theme])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (!e.key || e.key === storageKey) setStale(true)
    }
    function resize() {
      if (window.innerWidth > 850) setDrawer(false)
    }
    window.addEventListener('storage', sync)
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('resize', resize)
    }
  }, [])
  function show(next?: Panel) {
    setDrawer(false)
    setPanel(next)
    if (next === 'account') connect()
  }
  const close = () => {
    if (panel === 'shared') {
      const current = new URL(location.href)
      current.searchParams.delete('prompt')
      if (current.pathname.startsWith('/p/')) current.pathname = '/'
      history.replaceState(history.state, '', current)
    }
    show()
    setDraft(undefined)
    select(undefined)
  }
  function navigate(next: View, c = '') {
    setView(next)
    setCategory(c)
    search('')
    filter('')
    setDrawer(false)
    order(next === 'Recent' || next === 'Community' ? 'Newest first' : 'Last edited')
    if (next === 'Community') {
      setFeed('Curated')
      connect()
    }
    window.scrollTo(0, 0)
  }
  function done(s: string) {
    close()
    setNotice(s)
  }
  async function change(lib: Data, s: string) {
    await commit(lib)
    navigate('All prompts')
    done(s)
  }

  function edit(mode: Mode = 'create', p?: Prompt) {
    const now = new Date().toISOString()
    const item =
      mode === 'edit' && p
        ? p
        : normalize({
            ...p,
            id: crypto.randomUUID(),
            title: p ? (p.title + ' (copy)').slice(0, 120) : '',
            createdAt: now,
            updatedAt: now,
            category: p?.category || category || 'Uncategorized',
            favorite: !cloud && view === 'Favorites',
            starter: false,
            promptType: p?.promptType || (type && type !== 'Untagged' ? type : 'Text'),
          })
    setDraft({ mode, item: p ? item : { ...item, title: '' } })
    show('edit')
  }
  function share(p: Prompt) {
    // Copy text and settings only. Any upload must be chosen again in the public form.
    const item = normalize({
      ...p,
      id: '',
      mediaId: '',
      mediaType: '',
      cover: '',
      starter: false,
      favorite: false,
    })
    setDraft({ item, mode: account?.admin ? 'publish' : 'submit' })
    show('edit')
  }
  function create() {
    if (loading || error || saving) {
      setNotice('Wait for your library to finish syncing.')
      return
    }
    if (cloud) navigate('All prompts')
    edit()
  }
  function createPublic() {
    if (!account) show('account')
    else edit(account.admin ? 'publish' : 'submit')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (panel || drawer || e.isComposing || loading || error || saving) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        document.querySelector<HTMLButtonElement>('.mobile-find')?.click()
        document.getElementById('find')?.focus()
      } else if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'n' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')
      ) {
        e.preventDefault()
        create()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  async function save(p: Prompt, file: File | null) {
    if (!draft) return
    if (draft.mode === 'submit' || draft.mode === 'publish') {
      if (!account || (draft.mode === 'publish') !== account.admin)
        throw Error('Sign-in changed. Reopen the editor to continue.')
      const { contribute } = await import('./cloud')
      await contribute(p, file, account)
      setRefresh((r) => r + 1)
      navigate('Community')
      if (!account.admin) setFeed('My submissions')
      done(account.admin ? 'Prompt published' : 'Sent for review')
      return
    }
    const previous = prompts.find((item) => item.id === p.id)
    const blob = file || (draft.mode === 'duplicate' && p.mediaId ? await getBlob(p.mediaId) : null)
    if (draft.mode === 'duplicate' && p.mediaId && !blob)
      throw Error('Preview unavailable. Remove it before duplicating.')
    if (blob) {
      p.mediaId = mediaKey(account?.id)
      await storeBlob(p.mediaId, blob)
    } else if (draft.mode === 'duplicate') p.mediaId = ''
    const next = previous ? prompts.map((i) => (i === previous ? p : i)) : [p, ...prompts]
    try {
      await commit(withCategories(next, categories))
    } catch (e) {
      if (blob && !account) await removeBlob(p.mediaId).catch(() => {})
      throw e
    }
    if (
      previous?.mediaId &&
      previous.mediaId !== p.mediaId &&
      !next.some((i) => i.mediaId === previous.mediaId)
    )
      void removeBlob(previous.mediaId).catch(() => {})
    if (!previous) {
      if (category && p.category !== category) navigate('All prompts')
      else {
        search('')
        filter('')
        order(view === 'Recent' ? 'Newest first' : 'Last edited')
      }
      window.scrollTo(0, 0)
    } else if (category === 'Uncategorized' && !next.some((i) => i.category === category))
      navigate('All prompts')
    done(previous ? 'Changes saved' : 'Prompt saved')
  }
  async function savePublic(p: PublicPrompt) {
    if (prompts.some((item) => item.content === p.content && item.title === p.title)) {
      done('Already in your library')
      return
    }
    const now = new Date().toISOString()
    const item = normalize({ ...p, id: '', mediaType: '', createdAt: now, updatedAt: now })
    try {
      await commit(withCategories([item, ...prompts], categories))
      done(p.mediaUrl ? 'Prompt saved without the public media' : 'Saved to your library')
    } catch (e) {
      done((e as Error).message)
    }
  }
  async function saveCategory(name: string) {
    if (
      !name ||
      [...categories, 'Uncategorized'].some(
        (c) => c.toLowerCase() === name.toLowerCase() && !(panel === 'rename' && category === c),
      )
    )
      throw Error('Use a unique collection name.')
    const rename = panel === 'rename'
    await commit({
      categories: rename ? categories.map((c) => (c === category ? name : c)) : [...categories, name],
      prompts: rename
        ? prompts.map((p) => (p.category === category ? { ...p, category: name, starter: false } : p))
        : prompts,
    })
    navigate('Collection', name)
    done(rename ? 'Collection renamed' : 'Collection created')
  }
  const shared = {
    query,
    search,
    type,
    filter,
    list,
    toggle: (v: boolean) => {
      setList(v)
      pref('view', v ? 'list' : 'grid')
    },
    sort,
    order,
  }
  function open(p: Prompt) {
    select(p)
    show('details')
  }
  function reportPublic(p: PublicPrompt, from: 'shared' | 'details') {
    if (!account) {
      show('account')
      return
    }
    select(p)
    setReportFrom(from)
    show('report')
  }
  const blocked = loading || !!error || saving
  const space = !!category && category !== 'Uncategorized'
  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '')}>
      <Sidebar
        view={view}
        category={category}
        categories={categories}
        prompts={prompts}
        navigate={navigate}
        add={() => (blocked ? setNotice('Private library unavailable while syncing.') : show('collection'))}
        settings={() => show('settings')}
        transfer={() => (blocked ? setNotice('Wait for your library to load.') : show('transfer'))}
        account={() => show('account')}
        email={account?.email}
        open={drawer}
        toggle={toggleDrawer}
      />
      <main inert={drawer}>
        <Topbar
          theme={theme}
          toggleTheme={toggleTheme}
          query={query}
          search={search}
          sidebar={() => (window.innerWidth <= 850 ? toggleDrawer() : setCollapsed((v) => !v))}
          sidebarOpen={window.innerWidth <= 850 ? drawer : !collapsed}
          create={create}
          createPublic={createPublic}
          cloud={cloud}
        />
        <div className="content">
          {initial.failed && (
            <p className="banner" role="alert">
              Unable to read the local library. Saving is disabled to preserve your data.{' '}
              {initial.raw && (
                <button onClick={() => transferDownload(initial.raw!)}>Download original data</button>
              )}
            </p>
          )}
          {stale && !account && (
            <p className="banner" role="alert">
              Your library changed in another tab.{' '}
              <button onClick={() => location.reload()}>Reload library</button>
            </p>
          )}
          {cloud ? (
            <Suspense fallback={<p>Loading community…</p>}>
              <Community
                key={account?.admin ? 'admin' : 'public'}
                {...shared}
                feed={feed}
                setFeed={setFeed}
                account={account}
                open={open}
                save={savePublic}
                bulk={() => show('bulk')}
                reports={() => show('reportQueue')}
                refresh={refresh}
                notice={setNotice}
              />
            </Suspense>
          ) : (
            <Library
              {...shared}
              prompts={active}
              title={category || (account && view === 'All prompts' ? 'My library' : view)}
              status={
                loading ? (
                  <div role="status" className="empty">
                    Loading private library…
                  </div>
                ) : error ? (
                  <div className="empty">
                    <p role="alert">{error}</p>
                    <button className="secondary" onClick={reload}>
                      Try again
                    </button>
                  </div>
                ) : null
              }
              before={
                account &&
                view === 'All prompts' &&
                !category &&
                !loading &&
                !error && (
                  <div className="personal-line">
                    <LockKeyhole />
                    <span>{saving ? 'Saving…' : 'Private to your account'}</span>
                    <button disabled={blocked} onClick={() => show('transfer')}>
                      Import prompts
                    </button>
                  </div>
                )
              }
              heading={
                account && !category && view === 'All prompts' ? (
                  <button
                    className="icon"
                    title="Refresh library"
                    aria-label="Refresh library"
                    onClick={reload}
                    disabled={blocked}
                  >
                    <RefreshCw />
                  </button>
                ) : (
                  space && (
                    <Popover label="Manage collection" className="icon" button={<Ellipsis />} align="left">
                      <button onClick={() => show('rename')}>
                        <Pencil />
                        Rename
                      </button>
                      <button className="red" onClick={() => show('remove')}>
                        <Trash2 />
                        Delete collection
                      </button>
                    </Popover>
                  )
                )
              }
              actions={{
                open,
                star: async (p) => {
                  try {
                    await commit({
                      ...data,
                      prompts: prompts.map((i) => (i === p ? { ...i, favorite: !i.favorite } : i)),
                    })
                  } catch (e) {
                    setNotice((e as Error).message)
                  }
                },
                menu: (p) => (
                  <>
                    <button onClick={() => edit('edit', p)}>
                      <Pencil />
                      Edit
                    </button>
                    <button onClick={() => edit('duplicate', p)}>
                      <CopyPlus />
                      Duplicate
                    </button>
                    {account && (
                      <button onClick={() => share(p)}>
                        <Globe2 />
                        Share publicly…
                      </button>
                    )}
                    <button
                      className="red"
                      onClick={() => {
                        select(p)
                        show('delete')
                      }}
                    >
                      <Trash2 />
                      Delete
                    </button>
                  </>
                ),
              }}
              empty={
                view === 'Favorites' ? (
                  <>
                    <h2>No favorites yet</h2>
                    <p>Use the star on a prompt to keep it here.</p>
                    <button className="secondary" onClick={() => navigate('All prompts')}>
                      Browse library
                    </button>
                  </>
                ) : (
                  <>
                    <h2>{category ? 'This collection is empty' : 'Your library is empty'}</h2>
                    <p>
                      {account
                        ? 'Create a private prompt or save a copy from Community.'
                        : 'Save a prompt here or import a library from your device.'}
                    </p>
                    <button className="secondary" onClick={create}>
                      Create a prompt
                    </button>
                    {account ? (
                      <button className="link" onClick={() => navigate('Community')}>
                        Browse public prompts
                      </button>
                    ) : (
                      <button className="link" onClick={() => show('transfer')}>
                        Import prompts
                      </button>
                    )}
                  </>
                )
              }
            />
          )}
        </div>
      </main>
      {panel === 'edit' && draft && (
        <Suspense
          fallback={
            <span role="status" className="toast">
              Opening editor…
            </span>
          }
        >
          <Editor
            {...draft}
            personal={!!account}
            categories={
              cloud
                ? [
                    'Writing',
                    'Development',
                    'Creative',
                    'Research',
                    'Productivity',
                    'AI agents',
                    'Automations',
                    'Image generation',
                    'Video generation',
                    'Audio & voice',
                    'Other',
                  ]
                : categories
            }
            close={close}
            save={save}
          />
        </Suspense>
      )}
      {panel === 'shared' && link !== null && (
        <Suspense
          fallback={
            <p role="status" className="toast">
              Opening shared prompt…
            </p>
          }
        >
          <SharedPrompt
            value={link}
            close={close}
            save={savePublic}
            blocked={blocked}
            report={(p) => reportPublic(p, 'shared')}
          />
        </Suspense>
      )}
      {panel === 'details' && selected && (
        <Details
          p={selected}
          close={close}
          report={(p) => reportPublic(p, 'details')}
          actions={
            'source' in selected ? (
              selected.source !== 'prompt_suggestions' && (
                <button className="secondary" onClick={() => savePublic(selected)}>
                  <BookmarkPlus />
                  Save to library
                </button>
              )
            ) : (
              <button className="secondary" onClick={() => edit('edit', selected)}>
                <Pencil />
                Edit
              </button>
            )
          }
        />
      )}
      {panel === 'report' && selected && 'source' in selected && account && (
        <Suspense
          fallback={
            <p role="status" className="toast">
              Opening report…
            </p>
          }
        >
          <ReportForm
            item={selected}
            account={account}
            close={() => show(reportFrom)}
            done={() => {
              show(reportFrom)
              setNotice('Report submitted')
            }}
          />
        </Suspense>
      )}
      {panel === 'reportQueue' && account?.admin && (
        <Suspense
          fallback={
            <p role="status" className="toast">
              Opening report queue…
            </p>
          }
        >
          <ReportQueue
            account={account}
            close={close}
            changed={(message) => {
              setRefresh((r) => r + 1)
              setNotice(message)
            }}
          />
        </Suspense>
      )}
      {panel === 'account' && <AccountDialog account={account} close={close} done={done} />}
      {panel === 'transfer' && <Transfer owner={account?.id} library={data} close={close} apply={change} />}
      {panel === 'bulk' && account?.admin && (
        <Transfer
          library={data}
          close={close}
          apply={change}
          adminPublish={async (items) => {
            const { bulkPublish } = await import('./cloud')
            await bulkPublish(items, account)
            setRefresh((r) => r + 1)
            done('Published ' + items.length + ' prompts')
          }}
        />
      )}
      {panel === 'settings' && (
        <Settings
          admin={!!account?.admin}
          close={close}
          theme={theme}
          toggle={toggleTheme}
          personal={!!account}
          exampleCount={starterCount}
          remove={() => show('clear')}
        />
      )}
      {(panel === 'collection' || panel === 'rename') && (
        <CollectionForm close={close} name={panel === 'rename' ? category : ''} save={saveCategory} />
      )}
      {panel === 'clear' && (
        <Confirm
          close={close}
          title="Remove starter prompts?"
          body="This removes the built-in examples, including starred examples. Prompts you edited or created will stay."
          danger
          label="Remove starters"
          action={() =>
            change({ ...data, prompts: prompts.filter((p) => !p.starter) }, 'Starter prompts removed')
          }
        />
      )}
      {panel === 'remove' && (
        <Confirm
          close={close}
          title="Delete collection?"
          body={'Prompts in “' + category + '” will move to Uncategorized.'}
          danger
          label="Delete collection"
          action={() =>
            change(
              {
                categories: categories.filter((c) => c !== category),
                prompts: prompts.map((p) =>
                  p.category === category ? { ...p, category: 'Uncategorized' } : p,
                ),
              },
              'Collection deleted',
            )
          }
        />
      )}
      {panel === 'delete' && selected && (
        <Confirm
          close={close}
          title="Delete prompt?"
          body={
            account
              ? '“' +
                selected.title +
                '” and its preview will be removed from your private library on all devices.'
              : '“' + selected.title + '” and its preview will be removed from this browser.'
          }
          danger
          label="Delete prompt"
          action={async () => {
            const next = prompts.filter((p) => p.id !== selected.id)
            await commit({ ...data, prompts: next })
            if (selected.mediaId && !next.some((p) => p.mediaId === selected.mediaId))
              void removeBlob(selected.mediaId).catch(() => {})
            if (category === 'Uncategorized' && active.length === 1) navigate('All prompts')
            done('Prompt deleted')
          }}
        />
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
          <button className="icon" aria-label="Dismiss notification" onClick={() => setNotice('')}>
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
// Keep legacy Pages links on the existing canonical Vercel origin, including OAuth callbacks.
if (location.hostname === 'prompt-arch.pages.dev') {
  const target = new URL(location.href)
  target.host = 'prompt-arch-orpin.vercel.app'
  target.protocol = 'https:'
  location.replace(target.href)
} else {
  beginMonitoring()
  createRoot(document.getElementById('root')!).render(<Root />)
}
