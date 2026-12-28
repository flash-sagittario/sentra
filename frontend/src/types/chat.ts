export type AppRole = 'admin' | 'hr' | 'legal' | 'employee'

export type View = 'chat' | 'upload' | 'audit' | 'all'

export interface ChatGroup {
  id: string
  name: string
}

export interface ChatSummary {
  /** a UUID, the same id the chat has in the database and in its address (/chat/:id) */
  id: string
  title: string
  /** "uncategorized" (UNCATEGORIZED_ID) when the chat has no group */
  groupId: string
  pinned: boolean
  /** recency: the sidebar lists higher ranks first. It is the time of the last activity in milliseconds, so moving a chat or sending a message raises it. */
  rank: number
}

export type ModelId = 'A' | 'B' | 'C'

/** who can view a document: everyone, or one department (Admin can always view) */
export type AccessLevel = 'all' | 'hr' | 'legal' | 'admin'

export interface ChatMessage {
  /** a UUID, created in the browser when the question is sent */
  id: string
  question: string
  /** 24 hour HH:MM, for display */
  askedAt: string
  /** when the question was sent, milliseconds since 1970 (this is what is saved) */
  askedAtMs: number
  /** null while the answer is still loading */
  answer: string | null
  answeredAt?: string
  answeredAtMs?: number
  /** unique document filenames, empty when the answer is the no-info sentence */
  sources: string[]
  /** level of the whole answer, computed by the backend; absent on old and no-source messages */
  access?: AccessLevel
  /** level of each cited file, keyed by filename */
  sourceAccess?: Record<string, AccessLevel>
  model: ModelId
  /** the question was rejected or the request failed; such an answer is shown but never saved */
  failed?: boolean
  /** the failed answer can be asked again with Retry; false when the same question would fail the same way (too long) */
  retryable?: boolean
  /** the answer arrived but saving it failed; the chat shows "Not saved. Retry." for it */
  saveFailed?: boolean
}
