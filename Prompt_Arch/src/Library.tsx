import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownWideNarrow,
  Check,
  ChevronDown,
  Clock3,
  Ellipsis,
  Folder,
  FolderOpen,
  Globe2,
  Import,
  Layers,
  LayoutGrid,
  List,
  LogIn,
  LockKeyhole,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import { clipboard, sorts, types, unique, visible, type Prompt, type Sort, type View } from './model'
import { CopyButton, Cover, Popover, TypeIcon } from './ui'

type NavProps = {
  view: View
  category: string
  categories: string[]
  prompts: Prompt[]
  navigate: (view: View, category?: string) => void
  add: () => void
  settings: () => void
  transfer: () => void
  account: () => void
  email?: string
  open: boolean
  toggle: () => void
}
const nav = [
  ['All prompts', Layers],
  ['Favorites', Star],
  ['Recent', Clock3],
  ['Community', Globe2],
] as const
export function Sidebar({
  view,
  category,
  categories,
  prompts,
  navigate,
  add,
  settings,
  transfer,
  account,
  email,
  open,
  toggle,
}: NavProps) {
  const counts = new Map<string, number>()
  for (const item of prompts) counts.set(item.category, (counts.get(item.category) || 0) + 1)
  const drawer = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = drawer.current!
    if (!open) return
    const prev = document.activeElement
    el.querySelector('button')?.focus()
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        toggle()
        return
      }
      if (e.key !== 'Tab') return
      const nodes = el.querySelectorAll('button')
      const first = nodes[0],
        last = nodes[nodes.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [open, toggle])
  return (
    <>
      {open && <button className="scrim" onClick={toggle} tabIndex={-1} aria-label="Close navigation" />}
      <aside id="sidebar" className={open ? 'open' : ''} ref={drawer}>
        <div className="brand-row">
          <button className="brand" onClick={() => navigate('All prompts')}>
            <img src="/arch.svg" alt="" />
            Prompt Arch
          </button>
          <button className="icon mobile" onClick={toggle} aria-label="Close menu">
            <X />
          </button>
        </div>
        <div className="side-scroll">
          <h2>Workspace</h2>
          <nav aria-label="Workspace">
            {nav.map(([name, Icon]) => {
              const count =
                name === 'All prompts'
                  ? prompts.length
                  : name === 'Favorites'
                    ? prompts.filter((p) => p.favorite).length
                    : null
              return (
                <button
                  key={name}
                  className="side-item"
                  aria-current={view === name ? 'page' : undefined}
                  onClick={() => navigate(name)}
                >
                  <Icon />
                  {email && name === 'All prompts' ? 'My library' : name}
                  {count !== null && <span className="count">{count}</span>}
                </button>
              )
            })}
          </nav>
          <hr />
          <h2>
            Collections
            <button className="icon" aria-label="New collection" title="New collection" onClick={add}>
              <Plus />
            </button>
          </h2>
          <nav aria-label="Collections">
            {(counts.get('Uncategorized') ? [...categories, 'Uncategorized'] : categories).map((c, i) => (
              <button
                key={c}
                className="side-item"
                title={c}
                aria-current={category === c ? 'page' : undefined}
                onClick={() => navigate('Collection', c)}
              >
                <Folder className={'folder c' + (i % 6)} />
                <span className="truncate">{c}</span>
                <span className="count">{counts.get(c) || 0}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="side-bottom">
          <button className="side-item" onClick={transfer}>
            <Import />
            Import & export
          </button>
          <button className="side-item" onClick={settings}>
            <Settings />
            Settings
          </button>
          <hr />
          <button className="account" onClick={account}>
            <span className="avatar" aria-hidden>
              {email ? email[0].toUpperCase() : <UserRound />}
            </span>
            <span className="account-name">
              <strong className="truncate">{email || 'Guest user'}</strong>
              <small>{email ? 'My account' : 'Sign in'}</small>
            </span>
            {email ? <Ellipsis /> : <LogIn />}
          </button>
        </div>
      </aside>
    </>
  )
}

type TopProps = {
  theme: string
  toggleTheme: () => void
  query: string
  search: (s: string) => void
  sidebar: () => void
  create: () => void
  createPublic: () => void
  sidebarOpen: boolean
  cloud: boolean
}
export function Topbar({
  theme,
  toggleTheme,
  query,
  search,
  sidebar,
  create,
  createPublic,
  sidebarOpen,
  cloud,
}: TopProps) {
  const [mobileSearch, setMobileSearch] = useState(false)
  useEffect(() => {
    if (mobileSearch) document.getElementById('find')?.focus()
  }, [mobileSearch])
  return (
    <div className={'topbar' + (mobileSearch || query ? ' show-search' : '')}>
      <button
        className="icon nav-toggle"
        onClick={sidebar}
        aria-label="Toggle navigation"
        aria-expanded={sidebarOpen}
        aria-controls="sidebar"
      >
        <Menu className="mobile" />
        <PanelLeft className="desktop" />
      </button>
      <span className="brand mobile-brand">
        <img src="/arch.svg" alt="" />
        Prompt Arch
      </span>
      <button className="icon mobile-find" aria-label="Open search" onClick={() => setMobileSearch(true)}>
        <Search />
      </button>
      <div className="search">
        <Search />
        <input
          id="find"
          type="search"
          value={query}
          aria-label="Search prompts"
          maxLength={cloud ? 256 : undefined}
          placeholder={cloud ? 'Search this archive…' : 'Search prompts, tags, models…'}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              search('')
              setMobileSearch(false)
            }
          }}
          onBlur={() => {
            if (!query) setMobileSearch(false)
          }}
        />
        {query ? (
          <button
            className="icon"
            aria-label="Clear search"
            onClick={() => {
              search('')
              document.getElementById('find')?.focus()
            }}
          >
            <X />
          </button>
        ) : (
          <kbd>⌘ K</kbd>
        )}
      </div>
      <button
        className="icon theme"
        aria-label={'Use ' + (theme === 'light' ? 'dark' : 'light') + ' theme'}
        onClick={toggleTheme}
      >
        {theme === 'light' ? <Moon /> : <Sun />}
      </button>
      {cloud ? (
        <Popover
          className="primary create"
          label="New prompt options"
          button={
            <>
              <Plus />
              <span>New prompt</span>
            </>
          }
        >
          <button onClick={create}>
            <LockKeyhole />
            Private prompt
          </button>
          <button onClick={createPublic}>
            <Globe2 />
            Share publicly
          </button>
        </Popover>
      ) : (
        <button className="primary create" aria-label="New prompt" onClick={create}>
          <Plus />
          <span>New prompt</span>
        </button>
      )}
    </div>
  )
}

type FilterProps = {
  type: string
  filter: (type: string) => void
  list: boolean
  toggle: (list: boolean) => void
  sort: Sort
  order: (sort: Sort) => void
  custom: string[]
}
function Filters({ type, filter, list, toggle, sort, order, custom }: FilterProps) {
  const main = ['', 'Text', 'Image', 'Video', 'Code']
  const rest = unique([...types, ...custom, 'Untagged']).filter((t) => !main.includes(t))
  return (
    <div className="toolbar">
      <div className="filters" role="group" aria-label="Prompt type">
        {main.map((t) => (
          <button key={t} className="chip" aria-pressed={type === t} onClick={() => filter(t)}>
            {t && <TypeIcon type={t} />}
            {t || 'All'}
          </button>
        ))}
        <Popover
          label="More prompt types"
          align="left"
          className={'chip more' + (main.includes(type) ? '' : ' chosen')}
          button={
            <>
              {main.includes(type) ? 'More' : type}
              <ChevronDown />
            </>
          }
        >
          {rest.map((t) => (
            <button key={t} onClick={() => filter(t)}>
              <TypeIcon type={t} />
              {t}
              {type === t && <Check />}
            </button>
          ))}
        </Popover>
      </div>
      <div className="sort-view">
        <Popover
          label={'Sort prompts, ' + sort}
          className="sort"
          button={
            <>
              <ArrowDownWideNarrow />
              <span>{sort}</span>
              <ChevronDown />
            </>
          }
        >
          {sorts.map((s) => (
            <button key={s} onClick={() => order(s)}>
              {s}
              {s === sort && <Check />}
            </button>
          ))}
        </Popover>
        <div className="toggle">
          <button
            className="icon"
            aria-label="Grid view"
            title="Grid view"
            aria-pressed={!list}
            onClick={() => toggle(false)}
          >
            <LayoutGrid />
          </button>
          <button
            className="icon"
            aria-label="List view"
            title="List view"
            aria-pressed={list}
            onClick={() => toggle(true)}
          >
            <List />
          </button>
        </div>
      </div>
    </div>
  )
}

export type CardActions<P extends Prompt> = {
  open: (p: P) => void
  copied?: (p: P) => void
  star?: (p: P) => void
  menu: (p: P) => ReactNode
  extra?: (p: P) => ReactNode
}
function Card<P extends Prompt>({
  p,
  a,
  filterTag,
}: {
  p: P
  a: CardActions<P>
  filterTag: (t: string) => void
}) {
  return (
    <article className="card">
      <div className="art">
        <Cover p={p} />
        <span className="type">
          <TypeIcon type={p.promptType} />
          {p.promptType}
        </span>
        {a.star && (
          <button
            className="star icon"
            title={p.favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={p.favorite}
            aria-label={'Favorite ' + p.title}
            onClick={() => a.star!(p)}
          >
            <Star />
          </button>
        )}
      </div>
      <div className="card-content">
        <div className="card-top">
          <h3>
            <button title={p.title} onClick={() => a.open(p)}>
              {p.title}
            </button>
          </h3>
          <Popover label={'Actions for ' + p.title} className="icon dots" button={<Ellipsis />}>
            {a.menu(p)}
          </Popover>
        </div>
        <p className="excerpt">{p.content.slice(0, 340)}</p>
        <div className="card-footer">
          <div className="tags">
            {p.tags.slice(0, 2).map((t) => (
              <button key={t} title={'Search for ' + t} onClick={() => filterTag(t)}>
                {t}
              </button>
            ))}
            {!p.tags.length && <span>{p.category}</span>}
          </div>
          <CopyButton compact text={clipboard(p)} onCopy={() => a.copied?.(p)} />
        </div>
        {a.extra?.(p)}
      </div>
    </article>
  )
}
type GridProps<P extends Prompt> = Omit<FilterProps, 'custom'> & {
  title: string
  query: string
  search: (q: string) => void
  prompts: P[]
  actions: CardActions<P>
  heading?: ReactNode
  before?: ReactNode
  empty: ReactNode
  status?: ReactNode
}
export function Library<P extends Prompt>({
  title,
  query,
  search,
  prompts,
  actions,
  heading,
  before,
  empty,
  status,
  ...filters
}: GridProps<P>) {
  const deferred = useDeferredValue(query)
  const results = useMemo(
    () => visible(prompts, deferred, filters.type, filters.sort),
    [prompts, deferred, filters.type, filters.sort],
  )
  const [limit, setLimit] = useState(36)
  useEffect(() => setLimit(36), [title, deferred, filters.type])
  return (
    <section className="library">
      <div className="heading">
        <h1>{title}</h1>
        <span className="total" aria-live="polite">
          {results.length}
        </span>
        {heading}
      </div>
      {before}
      <Filters {...filters} custom={prompts.map((p) => p.promptType)} />
      {status ||
        (!results.length ? (
          <div className="empty">
            <FolderOpen />
            {query || filters.type ? (
              <>
                <h2>No matching prompts</h2>
                <p>Try another term or prompt type.</p>
                <button
                  className="secondary"
                  onClick={() => {
                    search('')
                    filters.filter('')
                  }}
                >
                  Clear filters
                </button>
              </>
            ) : (
              empty
            )}
          </div>
        ) : (
          <div className={'grid' + (filters.list ? ' list' : '')}>
            {results.slice(0, limit).map((p) => (
              <Card
                p={p}
                a={actions}
                key={'source' in p ? String(p.source) + p.id : p.id}
                filterTag={search}
              />
            ))}
          </div>
        ))}
      {results.length > limit && (
        <button className="secondary load" onClick={() => setLimit(limit + 36)}>
          Show more
        </button>
      )}
    </section>
  )
}
