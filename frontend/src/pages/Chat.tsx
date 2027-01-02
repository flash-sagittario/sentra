import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useNavigate, useParams } from 'react-router'
import AllChats from '../components/AllChats'
import ChatNavbar from '../components/ChatNavbar'
import ChatPane from '../components/ChatPane'
import Icon from '../components/Icon'
import Sidebar from '../components/Sidebar'
import SourcesPanel from '../components/SourcesPanel'
import useIsDock, { useIsWide } from '../hooks/useIsDock'
import usePageTitle from '../hooks/usePageTitle'
import { isModelId, readStoredModel, storeModel, useAllowedModels } from '../lib/allowedModels'
import { newId, useChatStore } from '../lib/chatStore'
import { clockTimeOf } from '../lib/dates'
import { askQuery, failureOf, answerText, type QueryResult } from '../lib/queryApi'
import { roleFrom } from '../lib/role'
import { chatPath, VIEW_PATHS } from '../lib/routes'
import { sourceRefsFrom } from '../lib/sources'
import { supabase } from '../lib/supabase'
import { HATCH, THIN_SCROLLBAR } from '../lib/ui'
import type { AccessLevel, ModelId, View } from '../types/chat'
import NotFound from './NotFound'

const PAGE_NAMES: Record<Exclude<View, 'chat'>, string> = { upload: 'Upload', audit: 'Audit log', all: 'All chats' }

// The current time in milliseconds. It lives out here because the lint rule for pure components
// flags Date.now() written inside the component, even in an event handler such as send.
const nowMs = () => Date.now()

// A failed question keeps the loading dots up at least this long (milliseconds), for the first send
// and for Retry. Without it a server that is down fails in a few milliseconds and the bubble and
// Send button only flicker. A successful answer is never held back.
const FAIL_MIN_MS = 500
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

const TITLE_LENGTH = 80 // must match the check on chats.title in backend/sql/chat_history.sql; the sidebar and navbar cut the text visually and the tooltip shows it all

// How long the outline stays on a question and its answer after a jump (the mockup's 1.7s).
const HIGHLIGHT_MS = 1700
// On narrow screens the panel covers the chat, so the chat scrolls only after the panel has slid away.
const PANEL_SLIDE_MS = 220

// New chats are named after their first question. The full text is kept (up to TITLE_LENGTH) so the
// tooltip can show it; the "..." you see in the sidebar and navbar comes from CSS, not from the data.
function titleFrom(question: string) {
  const flat = question.replace(/\s+/g, ' ').trim()
  return flat.length > TITLE_LENGTH ? `${flat.slice(0, TITLE_LENGTH - 1)}\u2026` : flat
}

function Placeholder({ title, note, large = false }: { title: string; note: string; large?: boolean }) {
  return (
    <div className="w-full max-w-[960px]">
      <h2 className={`m-0 mb-4 font-bold ${large ? 'text-page leading-tight' : 'text-section'}`}>{title}</h2>
      <p className="m-0 text-app-text-dim">{note}</p>
    </div>
  )
}

const NOTICE_MS = 4000 // how long a notice stays before it fades away
const NOTICE_FADE_MS = 200 // length of the fade in and out

// A short message that slides in at the top of the page, lines up with the composer's width, and
// goes away by itself. It floats over the page, so the chat below never jumps when it appears or leaves.
// Give it a new key for every notice (see noticeKey in the store) so the timer starts again.
function Notice({ text, navHidden, onClear }: { text: string; navHidden: boolean; onClear: () => void }) {
  const [shown, setShown] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const clearTimer = useRef<number | undefined>(undefined)

  const dismiss = useCallback(() => {
    setLeaving(true)
    if (clearTimer.current === undefined) clearTimer.current = window.setTimeout(onClear, NOTICE_FADE_MS)
  }, [onClear])

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    const timer = window.setTimeout(dismiss, NOTICE_MS)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      // A notice that is replaced must not clear the one that replaces it.
      window.clearTimeout(clearTimer.current)
      clearTimer.current = undefined
    }
  }, [dismiss])

  const visible = shown && !leaving

  return (
    <div className={`pointer-events-none absolute right-[var(--sbw,0px)] left-0 z-16 ${navHidden ? 'top-3' : 'top-14'}`}>
      <div className="mx-auto w-full max-w-197 px-3.5 dock:max-w-206 dock:px-8">
        <div
          role="alert"
          className={`pointer-events-auto flex items-center gap-2 rounded-xl border border-app-border-strong bg-app-raised py-2 pr-2 pl-3.5 text-label text-app-text shadow-popup transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none ${
            visible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
          }`}
        >
          <p className="m-0 min-w-0 flex-1 py-1">{text}</p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={dismiss}
            className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-lg text-app-text-dim hover:bg-app-hover hover:text-app-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text"
          >
            <Icon name="x" />
          </button>
        </div>
      </div>
    </div>
  )
}

// A short message above the chat for a failed load, with a Try again button. It stays until the load works.
function Banner({ text, actionLabel, onAction, onDismiss }: { text: string; actionLabel?: string; onAction?: () => void; onDismiss?: () => void }) {
  return (
    <div
      role="alert"
      className="relative z-2 mx-3.5 mb-2 flex flex-none items-center gap-2 rounded-xl border border-app-border-strong bg-app-raised py-2 pr-2 pl-3.5 text-label text-app-text shadow-popup dock:mx-8"
    >
      <p className="m-0 min-w-0 flex-1 py-1">{text}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="h-8 flex-none cursor-pointer rounded-lg px-3 font-semibold hover:bg-app-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text"
        >
          {actionLabel}
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-lg text-app-text-dim hover:bg-app-hover hover:text-app-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text"
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  )
}

// view comes from the URL (see App.tsx), so each page has its own address and the browser back button works.
// A saved chat is at /chat/<id>; the id is read here with useParams.
export default function Chat({ session, view }: { session: Session; view: View }) {
  const role = roleFrom(session)
  const goTo = useNavigate()
  const { id: urlId } = useParams()
  const store = useChatStore()
  const isDock = useIsDock()
  const isWide = useIsWide()
  const [open, setOpen] = useState(isDock)
  const [prevDock, setPrevDock] = useState(isDock)
  // A new chat is not saved until its first answer arrived, so it has no address yet: it stays at "/"
  // and is remembered here. Once saved, the address /chat/<id> takes over.
  const [draftId, setDraftId] = useState<string | null>(null)
  const draftRef = useRef<string | null>(null)
  // Messages whose Retry is running, so a double tap cannot send the question twice.
  const retrying = useRef(new Set<string>())
  // The chosen access model: one choice for every chat, kept for this browser tab. The backend lists the
  // models it allows; once that list is known, a choice that is not allowed (for example a stored A)
  // counts as C. It is worked out on every render, so no effect has to correct it afterwards.
  const { models: allowedModels, loaded: modelsLoaded } = useAllowedModels()
  const [chosenModel, setChosenModel] = useState<ModelId>(readStoredModel)
  const model: ModelId = !modelsLoaded || allowedModels.includes(chosenModel) ? chosenModel : 'C'
  const setModel = (next: ModelId) => {
    setChosenModel(next)
    storeModel(next)
  }
  const [docsOpen, setDocsOpen] = useState(false)
  const [reveal, setReveal] = useState<{ messageId: string } | null>(null)
  // Set by an access pill: the panel tints the files that level can view. Tied to one chat.
  const [viewable, setViewable] = useState<{ level: AccessLevel; chatId: string } | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const highlightTimer = useRef<number | undefined>(undefined)
  const jumpTimer = useRef<number | undefined>(undefined)
  const docsButton = useRef<HTMLButtonElement>(null)

  // The open chat: the one in the address, or the new chat that is not saved yet.
  const activeChatId = view === 'chat' ? (urlId ?? draftId) : null
  // 'ready' unless the address names a chat whose messages are loading, failed to load, or do not exist.
  const chatState = view === 'chat' && urlId ? store.loadStateOf(urlId) : 'ready'

  // Tab title follows the page: the chat's own title, "New chat", or the admin page name.
  const activeChat = activeChatId !== null ? store.chats.find((c) => c.id === activeChatId) : undefined
  const pageName = view === 'chat' ? (activeChat?.title ?? 'New chat') : PAGE_NAMES[view]
  usePageTitle(`${pageName} | Sentra`)

  // Like the mockup: on wide screens the navbar is hidden while the sidebar is open and no chat
  // is open, because the sidebar already shows the logo and New chat there.
  const navHidden = isDock && open && activeChatId === null
  // On All chats the sidebar button sits on the title's row. Not while the load-error banner is
  // showing, because the floating button would cover it.
  const navOverlay = view === 'all' && !navHidden && store.status !== 'error'

  // The references panel belongs to the open chat, so it only shows while a chat is open.
  const showDocs = docsOpen && activeChat !== undefined

  // The highlight lasts only while the panel stays open on the chat whose pill was clicked.
  if (viewable && (!showDocs || viewable.chatId !== activeChatId)) setViewable(null)

  // Crossing the 700px breakpoint resets the sidebar to that size's default.
  if (prevDock !== isDock) {
    setPrevDock(isDock)
    setOpen(isDock)
  }

  // Below 1100px the sidebar and the panel never share the screen. Opening either one closes the
  // other (see the handlers below); this covers the window being made narrower while both are open.
  if (showDocs && open && !isWide) setOpen(false)

  // Esc closes the overlay sidebar, unless a menu or dialog is open (they handle Esc themselves).
  useEffect(() => {
    if (isDock || !open) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || document.querySelector('[role="menu"],[role="dialog"]')) return
      setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isDock, open])

  useEffect(
    () => () => {
      window.clearTimeout(highlightTimer.current)
      window.clearTimeout(jumpTimer.current)
    },
    [],
  )

  // Opening /chat/<id> loads that chat's messages (and shows the 404 page if it is not the person's).
  const { openChat } = store
  useEffect(() => {
    if (view === 'chat' && urlId) void openChat(urlId)
  }, [view, urlId, openChat])

  // A saved new chat moved to /chat/<id>: the address now shows it, so the draft is no longer needed.
  useEffect(() => {
    if (urlId !== undefined && draftRef.current === urlId) {
      draftRef.current = null
      setDraftId(null)
    }
  }, [urlId])

  const messages = activeChatId !== null ? (store.messages[activeChatId] ?? []) : []
  const busy = messages.some((m) => m.answer === null)

  // One entry per document the answers in this chat used, in order of first use, with the
  // questions it helped answer.
  const sourceRefs = sourceRefsFrom(messages)

  function changeDraft(id: string | null) {
    draftRef.current = id
    setDraftId(id)
  }

  // Leaving the new chat (for another chat or page): a draft that never got a saved answer goes away.
  function leaveDraft(next: string | null) {
    const current = draftRef.current
    if (current !== null && current !== next && store.dropUnsaved(current)) changeDraft(null)
  }

  // Saves an answered message. The first saved answer of a new chat gives the chat its address.
  async function saveAndSettle(chatId: string, messageId: string) {
    const saved = await store.saveMessage(chatId, messageId)
    // draftRef is still set while the new chat has no address, also when an earlier save failed halfway.
    if (!saved || draftRef.current !== chatId) return
    // Only when the person is still looking at the new chat, not if they went to another page meanwhile.
    if (window.location.pathname === VIEW_PATHS.chat) {
    goTo(chatPath(chatId), { replace: true })
  } else {
    changeDraft(null)
}
  }

  // Sends the question to /query (the same call QueryTest made) and fills in the answer when
  // it arrives. A new chat appears on screen at once and is saved together with its first answer.
  // The model chosen in the picker is sent with the question and kept on the message.
  async function send(question: string) {
    let chatId = activeChatId
    if (chatId === null) {
      chatId = store.createChat(titleFrom(question))
      changeDraft(chatId)
    }
    const id = newId()
    const askedAtMs = nowMs()
    store.addMessage(chatId, { id, question, askedAt: clockTimeOf(askedAtMs), askedAtMs, answer: null, sources: [], model })
    await ask(chatId, id, question, model)
  }

  // Asks the backend and fills in the answer of a message that is already on screen. The first send
  // and Retry both use it, so they behave the same way.
  async function ask(chatId: string, id: string, question: string, askedModel: ModelId) {
    const startedAt = nowMs()
    let result: QueryResult
    try {
      result = await askQuery(question, askedModel)
    } catch (err) {
      // A quick failure still keeps the loading dots up for FAIL_MIN_MS, so the error does not pop in.
      const remaining = FAIL_MIN_MS - (nowMs() - startedAt)
      if (remaining > 0) await wait(remaining)
      const answeredAtMs = nowMs()
      const { answer, retryable } = failureOf(err)
      store.updateMessage(chatId, id, { answer, sources: [], answeredAt: clockTimeOf(answeredAtMs), answeredAtMs, failed: true, retryable })
      // A failed answer is never saved. A new chat whose first question failed goes away once the person leaves it.
      if (draftRef.current !== chatId) store.dropUnsaved(chatId)
      return
    }
    const text = answerText(result.answer)
    const sources = result.sources.map((s) => s.filename)
    const sourceAccess = Object.fromEntries(result.sources.map((s) => [s.filename, s.access]))
    const answeredAtMs = nowMs()
    // The chip shows the model the backend says it ran.
    const reportedModel = result.model_used
    const usedModel = isModelId(reportedModel) ? reportedModel : askedModel
    store.updateMessage(chatId, id, { answer: text, sources, access: result.access ?? undefined, sourceAccess, model: usedModel, answeredAt: clockTimeOf(answeredAtMs), answeredAtMs, failed: false, retryable: false })
    await saveAndSettle(chatId, id)
  }

  // Retry on a failed answer: the same bubble goes back to the loading dots and the same question is
  // sent once more with the model it was first sent with. One press sends one request; nothing is retried automatically.
  async function retry(messageId: string) {
    const message = messages.find((m) => m.id === messageId)
    if (activeChatId === null || !message?.failed || !message.retryable || retrying.current.has(messageId)) return
    retrying.current.add(messageId)
    store.updateMessage(activeChatId, messageId, { answer: null, sources: [], access: undefined, sourceAccess: undefined, failed: false, retryable: false })
    try {
      await ask(activeChatId, messageId, message.question, message.model)
    } finally {
      retrying.current.delete(messageId)
    }
  }

  // "Not saved. Retry.": saves the answer that is already on screen. The question is not asked again.
  async function retrySave(messageId: string) {
    const key = `save:${messageId}`
    if (activeChatId === null || retrying.current.has(key)) return
    retrying.current.add(key)
    try {
      await saveAndSettle(activeChatId, messageId)
    } finally {
      retrying.current.delete(key)
    }
  }

  const closeDrawer = () => {
    if (!isDock) setOpen(false)
  }

  // Below 1100px the sidebar and the references panel never share the screen: opening one closes the other.
  function openSidebar() {
    if (!isWide) setDocsOpen(false)
    setOpen(true)
  }

  function toggleDocs() {
    setDocsOpen(!showDocs)
    if (!showDocs && !isWide) setOpen(false)
  }

  // An answer's "N references" button: open the panel with that question marked.
  function showSourcesFor(messageId: string) {
    setViewable(null)
    setReveal({ messageId })
    setDocsOpen(true)
    if (!isWide) setOpen(false)
  }

  // An answer's access pill: open the panel with the viewable files highlighted.
  function showViewableFor(level: AccessLevel) {
    if (activeChatId === null) return
    setReveal(null)
    setViewable({ level, chatId: activeChatId })
    setDocsOpen(true)
    if (!isWide) setOpen(false)
  }

  // Scrolls to the question and outlines it with its answer for a moment.
  function highlight(messageId: string) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(`question-${messageId}`)?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    setHighlightId(messageId)
    window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS)
  }

  // A question was clicked in the panel. Under 700px the panel covers the chat, so it closes first
  // and focus goes back to its button.
  function jumpTo(messageId: string) {
    if (isDock) {
      highlight(messageId)
      return
    }
    setDocsOpen(false)
    docsButton.current?.focus({ preventScroll: true })
    window.clearTimeout(jumpTimer.current)
    jumpTimer.current = window.setTimeout(() => highlight(messageId), PANEL_SLIDE_MS)
  }

  function newChat() {
    setDocsOpen(false)
    leaveDraft(null)
    changeDraft(null)
    if (view !== 'chat' || urlId) goTo(VIEW_PATHS.chat)
    closeDrawer()
  }

  function selectChat(id: string) {
    if (id !== activeChatId) setDocsOpen(false)
    leaveDraft(id)
    if (store.isDraft(id)) {
      // Not saved yet, so it has no address of its own: it stays at "/".
      changeDraft(id)
      if (view !== 'chat' || urlId) goTo(VIEW_PATHS.chat)
    } else {
      goTo(chatPath(id))
    }
    closeDrawer()
  }

  function navigate(next: 'upload' | 'audit' | 'all') {
    setDocsOpen(false)
    leaveDraft(null)
    goTo(VIEW_PATHS[next])
    closeDrawer()
  }

  function deleteChat(id: string) {
    store.deleteChat(id)
    if (activeChatId === id) {
      if (draftRef.current === id) changeDraft(null)
      if (urlId === id) goTo(VIEW_PATHS.chat, { replace: true })
      setDocsOpen(false)
    }
  }

  // Select mode on the All chats page deletes several chats at once.
  function deleteChats(ids: string[]) {
    store.deleteChats(ids)
    if (draftRef.current !== null && ids.includes(draftRef.current)) changeDraft(null)
  }

  // The address names a chat that does not exist or is not the person's: the 404 page, the same
  // answer for both, so a link never confirms that someone else's chat exists.
  if (chatState === 'missing') return <NotFound />

  return (
    <div className="h-full box-border pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] bg-app-bg text-app-text font-ui text-sm antialiased scheme-dark">
      <div className="relative h-full flex overflow-hidden">
        <Sidebar
          open={open}
          role={role}
          email={session.user.email ?? ''}
          view={view}
          activeChatId={activeChatId}
          store={store}
          onClose={() => setOpen(false)}
          onNewChat={newChat}
          onSelectChat={selectChat}
          onNavigate={navigate}
          onDeleteChat={deleteChat}
          loading={store.status === 'loading'}
          onSignOut={() => {
            void supabase.auth.signOut()
          }}
        />

        {open && <div className="absolute inset-0 z-20 bg-black/55 dock:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}

        <div className={`relative flex min-h-0 min-w-0 flex-1 flex-col bg-fixed ${HATCH}`}>
          <ChatNavbar
            hidden={navHidden}
            chat={activeChat}
            docsOpen={showDocs}
            docsCount={sourceRefs.length}
            onToggleDocs={toggleDocs}
            docsButtonRef={docsButton}
            showToggle={!open}
            store={store}
            onOpenSidebar={openSidebar}
            onDeleteChat={deleteChat}
            loading={chatState === 'loading'}
            fade={view === 'chat' && chatState !== 'error'}
            overlay={navOverlay}
          />

          {store.status === 'error' && <Banner text="Could not load your chats." actionLabel="Try again" onAction={store.retryLoad} />}
          {store.notice && <Notice key={store.noticeKey} text={store.notice} navHidden={navHidden} onClear={store.clearNotice} />}

          {view === 'chat' && chatState === 'error' && urlId && (
            <main className={`flex-1 min-h-0 overflow-y-auto ${THIN_SCROLLBAR} px-3.5 pb-6 dock:px-8 ${navHidden ? 'pt-15' : 'pt-6'}`}>
              <Placeholder title="Could not load this chat" note="Check your connection, then try again." />
              <button
                type="button"
                onClick={() => void store.openChat(urlId)}
                className="mt-4 h-10 cursor-pointer rounded-full border border-app-border px-4 text-label font-semibold hover:bg-app-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text"
              >
                Try again
              </button>
            </main>
          )}
          {view === 'chat' && chatState !== 'error' && (
            <ChatPane
              messages={messages}
              busy={busy}
              model={model}
              onModelChange={setModel}
              onSend={send}
              chatKey={activeChatId ?? 'new'}
              navHidden={navHidden}
              highlightId={highlightId}
              onShowSources={showSourcesFor}
              onShowAccess={showViewableFor}
              onRetry={retry}
              onRetrySave={retrySave}
              loading={chatState === 'loading'}
            />
          )}
          {view !== 'chat' && (
            <main className={`flex-1 min-h-0 overflow-y-auto ${THIN_SCROLLBAR} px-3.5 pb-6 dock:px-8 ${view === 'all' ? '' : navHidden ? 'pt-15' : 'pt-6'}`}>
              {view === 'upload' && <Placeholder title="Upload documents" note="Built in a later step. Visible to Admin only." />}
              {view === 'audit' && <Placeholder title="Audit log" note="Built in a later step. Visible to Admin only." />}
              {view === 'all' && <AllChats besideToggle={navOverlay} store={store} onOpenChat={selectChat} onDeleteChat={deleteChat} onDeleteChats={deleteChats} />}
            </main>
          )}
        </div>

        <SourcesPanel
          refs={sourceRefs}
          open={showDocs}
          chatKey={activeChatId ?? 'new'}
          reveal={reveal}
          viewable={viewable}
          toggleRef={docsButton}
          onJump={jumpTo}
          onClose={() => setDocsOpen(false)}
        />
      </div>
    </div>
  )
}
