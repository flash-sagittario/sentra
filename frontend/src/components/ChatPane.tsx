import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import ChatSkeleton from './ChatSkeleton'
import Composer from './Composer'
import EmptyChat from './EmptyChat'
import MessageList from './MessageList'
import useIsDock from '../hooks/useIsDock'
import { HATCH, HATCH_BEFORE, LIFT_TRANSITION } from '../lib/ui'
import type { AccessLevel, ChatMessage, ModelId } from '../types/chat'

interface Props {
  messages: ChatMessage[]
  busy: boolean
  model: ModelId
  onModelChange: (model: ModelId) => void
  onSend: (text: string) => void
  /** changes when the open chat changes */
  chatKey: string | number
  /** true while the page navbar is hidden: adds top space, as in the mockup */
  navHidden?: boolean
  /** the answer to outline after a jump from the sources panel */
  highlightId: string | null
  /** an answer's "N sources" button was clicked */
  onShowSources: (messageId: string) => void
  onShowAccess: (level: AccessLevel) => void
  /** a failed answer's Retry button was pressed */
  onRetry: (messageId: string) => void
  /** "Not saved. Retry." was pressed: saves the answer again */
  onRetrySave: (messageId: string) => void
  /** true while the open chat's messages are being loaded: shows the skeleton and locks the composer */
  loading?: boolean
}

// Fades its content in once, when it first appears. Used when messages replace the loading
// skeleton, so the swap is smooth. With enabled = false the content is shown at once.
function FadeIn({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(!enabled)
  useEffect(() => {
    if (shown) return
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [shown])
  return (
    <div className={`w-full transition-opacity duration-200 ease-out motion-reduce:transition-none ${shown ? 'opacity-100' : 'opacity-0'}`}>
      {children}
    </div>
  )
}

// Renders the scrolling message area and the composer as two children of the page's
// positioned panel: the composer is absolutely placed at the bottom of that panel.
export default function ChatPane({ messages, busy, model, onModelChange, onSend, chatKey, navHidden = false, highlightId, onShowSources, onShowAccess, onRetry, onRetrySave, loading = false }: Props) {
  const isDock = useIsDock()
  const empty = messages.length === 0 && !loading
  const centered = empty && isDock
  const scroller = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLDivElement>(null)
  const firstRun = useRef(true)
  // True only for the render where an opened chat finished loading: its messages fade in.
  const [prevLoading, setPrevLoading] = useState(loading)
  const [fadeIn, setFadeIn] = useState(false)
  if (prevLoading !== loading) {
    setPrevLoading(loading)
    setFadeIn(prevLoading && !loading)
  }

  // Keep three measurements in CSS variables:
  //   --cph  composer height, so the last message is never hidden behind it
  //   --sbw  scrollbar width, so the composer and the navbar fade do not cover the scrollbar
  //   --ctry how far to lift the composer to sit at the vertical centre of the panel
  useLayoutEffect(() => {
    const ms = scroller.current
    const cp = composer.current
    if (!ms || !cp) return
    const panel = cp.offsetParent as HTMLElement | null
    function sync() {
      if (!ms || !cp) return
      const atBottom = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 8
      ms.style.setProperty('--cph', `${cp.offsetHeight}px`)
      // Set on the panel (not the composer) so the navbar, a sibling of this pane, inherits it too.
      ;(panel ?? cp).style.setProperty('--sbw', `${ms.offsetWidth - ms.clientWidth}px`)
      if (panel) {
        cp.style.setProperty('--ctry', `${Math.max(0, Math.round(panel.clientHeight / 2 - cp.offsetHeight + 8))}px`)
      }
      if (atBottom) ms.scrollTop = ms.scrollHeight
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(ms)
    observer.observe(cp)
    if (panel) observer.observe(panel)
    return () => {
      observer.disconnect()
      panel?.style.removeProperty('--sbw')
    }
  }, [])

  // Slide the composer between centre and bottom, but only when the chat actually changes
  // state (not on first paint, and not while it is resized by typing).
  useLayoutEffect(() => {
    const cp = composer.current
    if (!cp) return
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const classes = LIFT_TRANSITION.split(' ')
    cp.classList.add(...classes)
    const timer = setTimeout(() => cp.classList.remove(...classes), 450)
    return () => clearTimeout(timer)
  }, [centered])

  const last = messages[messages.length - 1]
  const lastAnswer = last?.answer
  useLayoutEffect(() => {
    const ms = scroller.current
    if (ms) ms.scrollTop = ms.scrollHeight
  }, [chatKey, messages.length, lastAnswer])

  return (
    <>
      <div
        ref={scroller}
        aria-busy={loading}
        className={`flex min-h-0 flex-1 flex-col overflow-x-hidden px-3.5 pb-[calc(16px+var(--cph,0px))] [scrollbar-color:var(--color-app-raised)_transparent] [scrollbar-width:thin] dock:px-8 ${
          // While loading, the skeleton sits at the bottom and the top is clipped (like a long chat).
          loading ? 'justify-end overflow-y-hidden' : 'overflow-y-auto'
        } ${navHidden ? 'pt-15' : 'pt-6'}`}
      >
        {loading ? (
          <ChatSkeleton />
        ) : empty ? (
          <EmptyChat />
        ) : (
          <FadeIn key={chatKey} enabled={fadeIn}>
            <MessageList messages={messages} highlightId={highlightId} onShowSources={onShowSources} onShowAccess={onShowAccess} onRetry={onRetry} onRetrySave={onRetrySave} />
          </FadeIn>
        )}
      </div>

      <div
        ref={composer}
        className={`absolute right-[var(--sbw,0px)] bottom-0 left-0 z-10 mx-auto w-full max-w-197 bg-app-bg bg-fixed px-3.5 pt-2 pb-4 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-7 before:bg-app-bg before:bg-fixed before:[mask-image:linear-gradient(transparent,black)] dock:max-w-206 dock:px-8 ${HATCH} ${HATCH_BEFORE} ${
          centered ? 'translate-y-[calc(var(--ctry,0px)*-1)]' : ''
        }`}
      >
        <Composer
          busy={busy}
          model={model}
          onModelChange={onModelChange}
          onSend={onSend}
          centered={centered}
          focusKey={chatKey}
          disabled={loading}
        />
      </div>
    </>
  )
}
