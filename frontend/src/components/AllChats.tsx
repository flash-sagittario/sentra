import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import ConfirmDialog from './ConfirmDialog'
import ContextMenu, { type MenuTarget } from './ContextMenu'
import Icon from './Icon'
import InlineInput from './InlineInput'
import type { ChatStore } from '../lib/chatStore'
import { VIEW_PATHS } from '../lib/routes'
import { FADE_BELOW, HATCH } from '../lib/ui'
import type { ChatSummary } from '../types/chat'

const PAGE = 20 // rows drawn at first, and added each time the end of the list scrolls into view
const PINNED_FILTER = '__pinned__' // filter value for "Pinned"; a group id is a UUID or "uncategorized", so it cannot clash
const RENAME_LENGTH = 40 // same as the rename box in the sidebar
const LONG_PRESS_MS = 450
// The search box moves to its own row when the title, filter and Select button leave less than this much room for it.
const SEARCH_ROOM = 280
// When the title shares its row with the sidebar button, search moves down if it would get less than this.
const SEARCH_MIN = 200
// Applied one at a time, only until the header row fits.
const LEVELS = ['data-c1', 'data-c2', 'data-c3']

// Start the row in line with the centred content, but never closer than 12px to the sidebar button.
const BESIDE =
  'pr-3.5 pl-[max(14px,calc(42px+50%-50cqw))] dock:pl-[max(14px,calc(24px+50%-50cqw))] data-[c3]:gap-1 data-[c3]:pr-0'
// A control that turns into a square icon button.
const SQUARE_C1 = 'group-data-[c1]/head:w-9 group-data-[c1]/head:px-0'

// Width the row needs. The search button or box is counted separately, as searchWidth.
function rowNeeds(row: HTMLElement, searchWidth: number) {
  const css = getComputedStyle(row)
  const widths = Array.from(row.children)
    .filter((c): c is HTMLElement => c instanceof HTMLElement && !c.hasAttribute('data-search'))
    .map((c) => c.offsetWidth)
  if (searchWidth > 0) widths.push(searchWidth)
  const gaps = (parseFloat(css.columnGap) || 0) * (widths.length - 1)
  return widths.reduce((a, b) => a + b, gaps) + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight)
}

function shrinkToFit(row: HTMLElement, searchWidth: number) {
  LEVELS.forEach((l) => row.removeAttribute(l))
  for (const level of LEVELS) {
    if (rowNeeds(row, searchWidth) <= row.clientWidth) return
    row.setAttribute(level, '')
  }
}

interface Props {
  /** true when the sidebar button floats at the left of the title's row */
  besideToggle: boolean
  store: ChatStore
  /** opens the chat (the same function the sidebar uses) */
  onOpenChat: (id: string) => void
  onDeleteChat: (id: string) => void
  onDeleteChats: (ids: string[]) => void
}

type PendingDelete = { kind: 'one'; id: string } | { kind: 'many' }

const TB =
  'h-9 inline-flex flex-none items-center justify-center gap-1.5 px-3 rounded-[10px] border border-app-border text-label font-semibold text-app-text-dim cursor-pointer hover:text-app-text hover:border-app-border-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text'
const IB =
  'size-9 inline-flex flex-none items-center justify-center rounded-[10px] border border-app-border text-app-text-dim cursor-pointer hover:text-app-text hover:border-app-border-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text'

// Inline, so hiding does not depend on a stylesheet class. The element keeps its width for measuring.
const HIDDEN = { visibility: 'hidden' } as const

const noop = () => {}

// [full, short] text: "5 minutes ago" and "5m". The short one is shown below 450px.
function ago(ms: number): [string, string] {
  const unit = (n: number, word: string, short: string): [string, string] => [
    `${n} ${word}${n === 1 ? '' : 's'} ago`,
    `${n}${short}`,
  ]
  const minutes = Math.floor((Date.now() - ms) / 60000)
  if (minutes < 1) return ['Just now', 'Now']
  if (minutes < 60) return unit(minutes, 'minute', 'm')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return unit(hours, 'hour', 'h')
  const days = Math.floor(hours / 24)
  if (days < 7) return unit(days, 'day', 'd')
  if (days < 30) return unit(Math.floor(days / 7), 'week', 'w')
  if (days < 365) return unit(Math.floor(days / 30), 'month', 'mo')
  return unit(Math.floor(days / 365), 'year', 'y')
}

function Row({
  chat,
  selecting,
  picked,
  menuOpen,
  renaming,
  onActivate,
  onMenu,
  onRenameDone,
}: {
  chat: ChatSummary
  selecting: boolean
  picked: boolean
  menuOpen: boolean
  renaming: boolean
  onActivate: () => void
  onMenu: (e: MouseEvent<HTMLButtonElement>) => void
  onRenameDone: (value: string | null) => void
}) {
  if (renaming) {
    return (
      <div className="flex min-h-[52px] w-full items-center rounded-lg py-1.5 pr-2 pl-3.5">
        <InlineInput initial={chat.title} maxLength={RENAME_LENGTH} label="Rename chat" className="flex-1" onDone={onRenameDone} />
      </div>
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      data-chat-id={chat.id}
      aria-pressed={selecting ? picked : undefined}
      onClick={onActivate}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onActivate()
        }
      }}
      className={`group relative flex min-h-[52px] w-full cursor-pointer select-none items-center gap-3 rounded-lg py-1.5 pr-2 pl-3.5 [-webkit-touch-callout:none] after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-app-border last:after:opacity-0 hover:bg-app-hover hover:after:opacity-0 has-[+div:hover]:after:opacity-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-app-text ${
        menuOpen ? 'bg-app-hover after:opacity-0' : ''
      }`}
    >
      {selecting && (
        <span
          className={`grid size-5 flex-none place-items-center rounded-md border-[1.5px] ${
            picked ? 'border-app-primary bg-app-primary text-app-bg' : 'border-app-border-strong text-transparent'
          }`}
        >
          <Icon name="check" size={14} />
        </span>
      )}
      <span title={chat.title} className="min-w-0 flex-1 truncate text-lead">
        {chat.title}
      </span>
      <div className="grid flex-none items-center justify-items-end [&>*]:[grid-area:1/1]">
        <time
          className={`pointer-events-none pr-1.5 text-label whitespace-nowrap text-app-muted group-hover:opacity-0 group-focus-within:opacity-0 [@media(hover:none)]:opacity-100! ${
            menuOpen ? 'opacity-0' : ''
          }`}
        >
          <span className="max-xs:hidden">{ago(chat.rank)[0]}</span>
          <span className="xs:hidden">{ago(chat.rank)[1]}</span>
        </time>
        {!selecting && (
          <button
            type="button"
            data-dots=""
            aria-label="Chat options"
            onClick={(e) => {
              e.stopPropagation()
              onMenu(e)
            }}
            className={`relative isolate z-10 inline-flex h-11 w-8 cursor-pointer items-center justify-center text-app-muted before:absolute before:top-1/2 before:left-1/2 before:-z-10 before:size-8 before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-lg hover:text-app-text hover:before:bg-app-raised focus-visible:opacity-100 focus-visible:outline-none focus-visible:before:bg-app-raised group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:w-0 [@media(hover:none)]:overflow-hidden [@media(hover:none)]:opacity-0! ${
              menuOpen ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <Icon name="dotsV" />
          </button>
        )}
      </div>
    </div>
  )
}

export default function AllChats({ besideToggle, store, onOpenChat, onDeleteChat, onDeleteChats }: Props) {
  const { chats, groups } = store
  const goTo = useNavigate()
  const location = useLocation()

  // Select mode lives in the history entry (location.state), like the mockup's pushState: the phone's
  // back button leaves select mode instead of the page, and the page keeps its search and filter.
  const selecting = (location.state as { selecting?: boolean } | null)?.selecting === true

  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [groupFilter, setGroupFilter] = useState<string | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [prevSelecting, setPrevSelecting] = useState(selecting)
  const [menu, setMenu] = useState<MenuTarget | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  // true when the search box has no room beside the title, filter and Select, so it sits on its own row below
  const [searchOwnRow, setSearchOwnRow] = useState(false)

  // true when the title, search, filter and Select do not fit on one row
  const [stacked, setStacked] = useState(false)

  const headerRef = useRef<HTMLDivElement>(null)
  const selectRowRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLSpanElement>(null)
  const selectButton = useRef<HTMLButtonElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const filterWrap = useRef<HTMLDivElement>(null)
  const filterButton = useRef<HTMLButtonElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const pressTimer = useRef<number | undefined>(undefined)
  const pressFired = useRef(false)
  const pressStart = useRef({ x: 0, y: 0 })

  // Leaving select mode (Done, back button, deleting) clears the ticks.
  if (prevSelecting !== selecting) {
    setPrevSelecting(selecting)
    if (!selecting) setSelected(new Set())
  }

  // A filter on a group that was deleted meanwhile counts as "All groups".
  const filter =
    groupFilter !== null && groupFilter !== PINNED_FILTER && !groups.some((g) => g.id === groupFilter) ? null : groupFilter
  const filterLabel = filter === null ? 'All groups' : filter === PINNED_FILTER ? 'Pinned' : (groups.find((g) => g.id === filter)?.name ?? 'All groups')

  const matches = useMemo(() => {
    const k = query.trim().toLowerCase()
    return chats
      .filter(
        (c) =>
          (filter === null || (filter === PINNED_FILTER ? c.pinned : c.groupId === filter)) &&
          (!k || c.title.toLowerCase().includes(k)),
      )
      .sort((a, b) => b.rank - a.rank || (a.id < b.id ? 1 : -1))
  }, [chats, query, filter])

  // Only ticks that are still in the results count (a search or filter change can hide ticked rows).
  const picked = matches.filter((c) => selected.has(c.id)).map((c) => c.id)
  const allPicked = matches.length > 0 && picked.length === matches.length
  const hasMore = matches.length > shown

  // ---- infinite scroll: the marker below the last row asks for 20 more when it comes into view ----
  useEffect(() => {
    const el = moreRef.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShown((n) => n + PAGE)
      },
      { rootMargin: '160px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, shown])

  // ---- search box: beside the buttons when there is room, else on its own row ------------------
  // The same rule as the mockup: add up the title, filter and Select widths, the gaps, the page padding
  // and the room the search box needs, and compare with the width of the header.
  useEffect(() => {
    const header = headerRef.current
    const found: (HTMLElement | null)[] = [titleRef.current, filterWrap.current, selectButton.current]
    const parts = found.filter((p): p is HTMLElement => p !== null)
    if (besideToggle || !header || parts.length < 3) return
    const measure = () => {
      const used = parts.reduce((sum, p) => sum + p.offsetWidth, 0)
      // 24 = three gaps of 8, 12 = space left of the search box, 28 = the header's side padding
      // 36 = the search button
      setStacked(used + 36 + 24 + 28 > header.clientWidth)
      setSearchOwnRow(used + 24 + 12 + 28 + SEARCH_ROOM > header.clientWidth)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(header)
    parts.forEach((p) => ro.observe(p))
    return () => ro.disconnect()
  }, [selecting, besideToggle])

  // ---- beside the sidebar button: everything stays on one row, shrinking only as far as needed ----
  useLayoutEffect(() => {
    if (!besideToggle) return
    const row = selecting ? selectRowRef.current : headerRef.current
    if (!row) return
    const fit = () => {
      if (selecting) return shrinkToFit(row, 0)
      LEVELS.forEach((l) => row.removeAttribute(l))
      const ownRow = searchOpen && rowNeeds(row, SEARCH_MIN) > row.clientWidth
      setSearchOwnRow(ownRow)
      setStacked(false)
      shrinkToFit(row, ownRow ? 0 : searchOpen ? SEARCH_MIN : 36)
    }
    const ro = new ResizeObserver(fit)
    ro.observe(row)
    fit()
    void document.fonts.ready.then(fit)
    return () => {
      ro.disconnect()
      // or the buttons would stay icon-only after the sidebar opens
      LEVELS.forEach((l) => row.removeAttribute(l))
    }
  })

  // With no room beside them, an open search box takes the place of the filter and Select.
  const searchTakesOver = !besideToggle && searchOpen && searchOwnRow

  // ---- group filter menu ----------------------------------------------------------------------
  useEffect(() => {
    if (!filterOpen) return
    const root = filterWrap.current
    root?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    function onDown(e: globalThis.MouseEvent) {
      if (!root?.contains(e.target as Node)) setFilterOpen(false)
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setFilterOpen(false)
      filterButton.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [filterOpen])

  function onFilterKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'))
    const i = items.indexOf(e.target as HTMLElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }

  function pickFilter(next: string | null) {
    setGroupFilter(next)
    setShown(PAGE)
    setFilterOpen(false)
    filterButton.current?.focus()
  }

  // ---- search -----------------------------------------------------------------------------------
  function openSearch() {
    setSearchOpen(true)
    setTimeout(() => searchInput.current?.focus(), 0)
  }

  function closeSearch() {
    setSearchOpen(false)
    setQuery('')
    setShown(PAGE)
    setTimeout(() => searchButton.current?.focus(), 0)
  }

  // ---- select mode ----------------------------------------------------------------------------
  function enterSelect() {
    setMenu(null)
    setFilterOpen(false)
    goTo(VIEW_PATHS.all, { state: { selecting: true } })
  }

  function exitSelect() {
    if (selecting) goTo(-1)
  }

  // Esc leaves select mode, unless a menu, dialog or the search box is using it.
  useEffect(() => {
    if (!selecting) return
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (document.querySelector('[role="menu"],[role="dialog"]')) return
      if ((e.target as HTMLElement).tagName === 'INPUT') return
      goTo(-1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selecting, goTo])

  function toggleTick(id: string) {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // ---- row menu and long press ------------------------------------------------------------------
  function toggleMenu(next: MenuTarget) {
    setMenu((cur) => (cur && cur.kind === next.kind && cur.id === next.id ? null : next))
  }

  function closeMenu(restoreFocus: boolean) {
    const trigger = menu?.trigger
    setMenu(null)
    if (restoreFocus && trigger) requestAnimationFrame(() => trigger.focus())
  }

  // The menu closes when the page scrolls, like the sidebar's.
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    document.addEventListener('scroll', close, true)
    return () => document.removeEventListener('scroll', close, true)
  }, [menu])

  const cancelPress = () => {
    window.clearTimeout(pressTimer.current)
    pressTimer.current = undefined
  }

  useEffect(() => {
    document.addEventListener('scroll', cancelPress, true)
    return () => {
      document.removeEventListener('scroll', cancelPress, true)
      cancelPress()
    }
  }, [])

  // On touch screens a long press on a row opens its menu (the dots button is the menu's anchor).
  function onListPointerDown(e: PointerEvent<HTMLDivElement>) {
    pressFired.current = false
    cancelPress()
    if (selecting || !window.matchMedia('(hover: none)').matches) return
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-chat-id]')
    const id = row?.dataset.chatId
    const dots = row?.querySelector<HTMLElement>('[data-dots]')
    if (!id || !dots) return
    pressStart.current = { x: e.clientX, y: e.clientY }
    pressTimer.current = window.setTimeout(() => {
      pressFired.current = true
      if ('vibrate' in navigator) navigator.vibrate(10)
      setMenu({ kind: 'chat', id, trigger: dots })
    }, LONG_PRESS_MS)
  }

  function onListPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (pressTimer.current === undefined) return
    if (Math.hypot(e.clientX - pressStart.current.x, e.clientY - pressStart.current.y) > 8) cancelPress()
  }

  // Lifting the finger after a long press sends a click, which would close the menu that just opened
  // and open the chat. This swallows that one click.
  function onListPointerEnd() {
    cancelPress()
    if (!pressFired.current) return
    const swallow = (e: Event) => {
      e.stopPropagation()
      e.preventDefault()
    }
    window.addEventListener('click', swallow, true)
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 350)
  }

  function activate(id: string) {
    if (pressFired.current) {
      pressFired.current = false
      return
    }
    if (selecting) toggleTick(id)
    else onOpenChat(id)
  }

  function finishRename(id: string, value: string | null) {
    setRenaming(null)
    if (value) store.renameChat(id, value)
  }

  // ---- delete dialogs ------------------------------------------------------------------------------
  let dialog = null
  if (pendingDelete?.kind === 'one') {
    const id = pendingDelete.id
    dialog = (
      <ConfirmDialog
        title="Delete chat?"
        body="Are you sure you want to delete this chat?"
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          onDeleteChat(id)
          setPendingDelete(null)
        }}
      />
    )
  } else if (pendingDelete?.kind === 'many') {
    const k = picked.length
    dialog = (
      <ConfirmDialog
        title={`Delete ${k} ${k === 1 ? 'chat' : 'chats'}?`}
        body={`This will permanently delete ${k === 1 ? 'the selected chat' : `the ${k} selected chats`}.`}
        confirmLabel="Delete chats"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          onDeleteChats(picked)
          setPendingDelete(null)
          exitSelect()
        }}
      />
    )
  }

  // ---- what the list says when it has no rows -----------------------------------------------------
  let emptyText = ''
  if (store.status === 'loading') emptyText = 'Loading chats...'
  else if (matches.length === 0) emptyText = query.trim() || filter !== null ? 'No chats match.' : 'No chats yet.'

  return (
    <>
      {/* Sticky bar across the whole page width. It starts where it sticks, 24px from the top.
          z-15: above the rows' buttons, below the sidebar overlay. */}
      <div
        className={`@container sticky top-0 z-15 -mx-3.5 bg-app-bg bg-fixed px-3.5 pt-6 pb-4 [--sbw:0px] dock:-mx-8 dock:px-8 ${HATCH} ${FADE_BELOW}`}
      >
        <div className="mx-auto w-full max-w-[960px]">
      {selecting ? (
        <div ref={selectRowRef} className={`group/head flex min-h-9 items-center gap-2 ${besideToggle ? BESIDE : 'px-3.5'}`}>
          <span className="mr-auto whitespace-nowrap text-lead font-semibold">{picked.length} selected</span>
          {!allPicked && matches.length > 0 && (
            <button type="button" onClick={() => setSelected(new Set(matches.map((c) => c.id)))} aria-label="Select all" className={TB}>
              <span className="group-data-[c3]/head:hidden">Select all</span>
              <span className="hidden group-data-[c3]/head:inline">All</span>
            </button>
          )}
          {picked.length > 0 && (
            <button
              type="button"
              onClick={() => setPendingDelete({ kind: 'many' })}
              aria-label="Delete"
              className={`${SQUARE_C1} inline-flex h-9 flex-none cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-app-error px-3.5 text-label font-semibold text-app-error hover:bg-app-error/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text`}
            >
              <Icon name="trash" size={16} />
              <span className="group-data-[c1]/head:hidden">Delete</span>
            </button>
          )}
          <button type="button" aria-label="Exit select mode" title="Done" onClick={exitSelect} className={IB}>
            <Icon name="x" size={16} />
          </button>
        </div>
      ) : (
        <div ref={headerRef} className={`group/head flex flex-wrap items-center gap-2 ${besideToggle ? BESIDE : 'px-3.5'}`}>
          <h2
            className={`m-0 mr-auto flex-none leading-tight font-bold whitespace-nowrap ${
              besideToggle
                ? 'text-[clamp(18px,6.5vw,28px)] group-data-[c3]/head:text-[17px]'
                : `text-2xl max-xs:mb-2 max-xs:basis-full xs:text-page ${stacked || searchTakesOver ? 'mb-2 basis-full' : ''}`
            }`}
          >
            {/* measured instead of the h2, which can be as wide as the whole row */}
            <span ref={titleRef} className="inline-block">All chats</span>
          </h2>

          {searchOpen ? (
            <div
              data-search=""
              className={`flex h-9 items-center gap-2 rounded-xl border border-app-border-input bg-app-raised pr-1 pl-3 text-app-text-dim focus-within:border-app-primary focus-within:shadow-[0_0_0_3px_rgba(255,90,31,0.25)] ${
                searchOwnRow
                  ? besideToggle
                    ? 'order-last -ml-7 min-w-0 grow basis-[calc(100%+28px)] dock:-ml-2.5 dock:basis-[calc(100%+10px)]'
                    : 'min-w-0 grow basis-full'
                  : `max-w-105 min-w-0 flex-1 basis-0 ${besideToggle ? '' : 'ml-3'}`
              }`}
            >
              <Icon name="search" size={16} />
              <input
                ref={searchInput}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setShown(PAGE)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    closeSearch()
                  }
                }}
                placeholder="Search your chats"
                aria-label="Search chats"
                autoComplete="off"
                enterKeyHint="search"
                className="min-w-0 flex-1 border-0 bg-transparent text-base text-app-text outline-0 placeholder:text-app-muted dock:text-sm"
              />
              <button
                type="button"
                aria-label="Close search"
                title="Close search"
                onClick={closeSearch}
                className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-lg text-app-text-dim hover:bg-app-hover hover:text-app-text focus-visible:outline-2 focus-visible:outline-app-text"
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          ) : (
            <button ref={searchButton} data-search="" type="button" aria-label="Search chats" title="Search" onClick={openSearch} className={IB}>
              <Icon name="search" size={16} />
            </button>
          )}

          <div ref={filterWrap} style={searchTakesOver ? HIDDEN : undefined} className={`flex-none ${searchTakesOver ? 'absolute' : 'relative'}`}>
            <button
              ref={filterButton}
              type="button"
              aria-haspopup="menu"
              aria-expanded={filterOpen}
              aria-label="Filter by group"
              onClick={() => setFilterOpen((o) => !o)}
              className={`${TB} ${SQUARE_C1} ${filter !== null ? 'border-app-primary text-app-text group-data-[c1]/head:text-app-primary' : ''}`}
            >
              <Icon name="filter" size={16} />
              <span className={`max-w-35 truncate group-data-[c1]/head:hidden ${filter === null && !besideToggle ? 'max-xs:hidden' : ''}`}>{filterLabel}</span>
              <Icon name="chevD" size={14} className="group-data-[c1]/head:hidden" />
            </button>
            {filterOpen && (
              <div
                role="menu"
                onKeyDown={onFilterKey}
                // on row 2 the menu starts at the search button (44px = its width plus the gap), else it ends at Filter
                className={`absolute top-[calc(100%+6px)] z-10 flex min-w-[210px] max-w-[min(280px,calc(100vw-72px))] flex-col gap-0.5 rounded-xl border border-app-border bg-app-popup p-1.5 shadow-popup ${
                  besideToggle ? 'right-0' : stacked ? '-left-11' : 'right-0 max-xs:right-auto max-xs:-left-11'
                }`}
              >
                {[
                  { id: null, name: 'All groups' },
                  { id: PINNED_FILTER, name: 'Pinned' },
                ].map((o) => (
                  <FilterItem key={o.name} label={o.name} current={filter === o.id} onClick={() => pickFilter(o.id)} />
                ))}
                <hr className="my-1 border-0 border-t border-app-border" />
                {groups.map((g) => (
                  <FilterItem key={g.id} label={g.name} current={filter === g.id} onClick={() => pickFilter(g.id)} />
                ))}
              </div>
            )}
          </div>

          <button ref={selectButton} style={searchTakesOver ? HIDDEN : undefined} type="button" aria-label="Select" title="Select" onClick={enterSelect} className={`${TB} group-data-[c2]/head:w-9 group-data-[c2]/head:px-0 ${searchTakesOver ? 'absolute' : ''}`}>
            <Icon name="check" size={16} className="hidden group-data-[c2]/head:block" />
            <span className="group-data-[c2]/head:hidden">Select</span>
          </button>
        </div>
      )}
        </div>
      </div>

      <div className="mx-auto mt-3 w-full max-w-[960px]">
      <div
        onPointerDown={onListPointerDown}
        onPointerMove={onListPointerMove}
        onPointerUp={onListPointerEnd}
        onPointerCancel={onListPointerEnd}
        onContextMenu={(e) => {
          if (window.matchMedia('(hover: none)').matches && (e.target as HTMLElement).closest('[data-chat-id]')) e.preventDefault()
        }}
      >
        {matches.slice(0, shown).map((c) => (
          <Row
            key={c.id}
            chat={c}
            selecting={selecting}
            picked={selected.has(c.id)}
            menuOpen={menu?.kind === 'chat' && menu.id === c.id}
            renaming={renaming === c.id}
            onActivate={() => activate(c.id)}
            onMenu={(e) => toggleMenu({ kind: 'chat', id: c.id, trigger: e.currentTarget })}
            onRenameDone={(v) => finishRename(c.id, v)}
          />
        ))}
        {hasMore && (
          <div ref={moreRef} className="p-3.5 text-center text-micro text-app-muted">
            Loading more...
          </div>
        )}
        {emptyText && <p className="m-0 px-3.5 py-2 text-app-text-dim">{emptyText}</p>}
      </div>

      {menu && (
        <ContextMenu
          target={menu}
          chats={chats}
          groups={groups}
          onClose={closeMenu}
          onTogglePin={store.togglePin}
          onStartRename={(id) => setRenaming(id)}
          onMove={store.moveChat}
          onMoveToNewGroup={(id, name) => store.moveChat(id, store.addGroup(name))}
          onAskDeleteChat={(id) => setPendingDelete({ kind: 'one', id })}
          onStartRenameGroup={noop}
          onNewGroup={noop}
          onAskDeleteGroup={noop}
        />
      )}
      {dialog}
      </div>
    </>
  )
}

function FilterItem({ label, current, onClick }: { label: string; current: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={current}
      onClick={onClick}
      className={`flex h-9 w-full flex-none cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-label text-app-text hover:bg-app-raised focus-visible:bg-app-raised focus-visible:outline-none ${
        current ? 'bg-app-raised' : ''
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {current && <Icon name="check" size={16} />}
    </button>
  )
}
