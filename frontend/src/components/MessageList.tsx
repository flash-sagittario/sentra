import { Fragment, useEffect, useState } from 'react'
import AnswerBubble from './AnswerBubble'
import UserBubble from './UserBubble'
import type { AccessLevel, ChatMessage } from '../types/chat'

interface Props {
  messages: ChatMessage[]
  /** the question and answer to outline for a moment after a jump from the references panel */
  highlightId: string | null
  onShowSources: (messageId: string) => void
  onShowAccess: (level: AccessLevel) => void
  /** a failed answer's Retry button was pressed */
  onRetry: (messageId: string) => void
  /** "Not saved. Retry." was pressed: saves the answer again */
  onRetrySave: (messageId: string) => void
}

// "Today", "Yesterday", or a full date like "30 December 2026"
function dateLabel(ms: number, now: Date) {
  const day = new Date(ms).toDateString()
  if (day === now.toDateString()) return 'Today'
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (day === yesterday.toDateString()) return 'Yesterday'
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}

// The current date, refreshed after midnight so an open chat changes "Today" to "Yesterday".
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = setTimeout(update, Math.max(midnight.getTime() - Date.now(), 0) + 1000)
    // a sleeping laptop can delay the timer, so also check when the tab is shown again
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [now])
  return now
}

export default function MessageList({ messages, highlightId, onShowSources, onShowAccess, onRetry, onRetrySave }: Props) {
  const now = useNow()

  return (
    <div className="mx-auto flex w-full max-w-190 flex-col gap-3.5">
      {messages.map((m, i) => {
        const label = dateLabel(m.askedAtMs, now)
        // a badge goes above the first message of each day
        const newDay = i === 0 || label !== dateLabel(messages[i - 1].askedAtMs, now)
        return (
          <Fragment key={m.id}>
            {newDay && (
              <div className="mt-2 first:mt-0 self-center rounded-[10px] bg-app-hover px-3 py-1.5 font-mono text-xs text-app-text-dim">{label}</div>
            )}
            <div id={`question-${m.id}`} className="scroll-mt-3">
              <UserBubble text={m.question} time={m.askedAt} />
            </div>
            <AnswerBubble message={m} highlighted={m.id === highlightId} onShowSources={onShowSources} onShowAccess={onShowAccess} onRetry={onRetry} onRetrySave={onRetrySave} />
          </Fragment>
        )
      })}
    </div>
  )
}
