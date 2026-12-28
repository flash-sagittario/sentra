import type { PostgrestError } from '@supabase/supabase-js'
import type { AccessLevel, ChatGroup, ChatMessage, ChatSummary, ModelId } from '../types/chat'
import { clockTimeOf } from './dates'
import { supabase } from './supabase'

// Every Supabase call for chat history lives in this file. chatStore.ts is the only file that
// calls it. Row-Level Security (backend/sql/chat_history.sql) lets each person read and change
// only their own rows, so none of these calls filters by user: the database does that.

// A chat with no group is saved with group_id = null and shown under this id as "Uncategorized".
export const UNCATEGORIZED_ID = 'uncategorized'

// The sidebar loads the newest chats up to this number (only titles, never messages).
const CHAT_LIMIT = 1000

// The database refuses a second group with the same name (ignoring capitals) for one person.
export class DuplicateGroupNameError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string) {
  return UUID.test(value)
}

// A new id for a chat, message or group, made in the browser so the screen never waits for the
// database. crypto.randomUUID only exists on https and localhost, so a phone that opens the dev
// server by its network address (http://192.168...) would fail; getRandomValues works everywhere.
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

interface ChatRow {
  id: string
  group_id: string | null
  title: string
  pinned: boolean
  updated_at: string
}

interface GroupRow {
  id: string
  name: string
}

interface MessageRow {
  id: string
  question: string
  answer: string
  sources: string[] | null
  access: AccessLevel | null
  source_access: Record<string, AccessLevel> | null
  model: ModelId
  asked_at: string
  answered_at: string
}

function chatFrom(row: ChatRow): ChatSummary {
  return {
    id: row.id,
    title: row.title,
    groupId: row.group_id ?? UNCATEGORIZED_ID,
    pinned: row.pinned,
    rank: Date.parse(row.updated_at),
  }
}

function messageFrom(row: MessageRow): ChatMessage {
  const askedAtMs = Date.parse(row.asked_at)
  const answeredAtMs = Date.parse(row.answered_at)
  return {
    id: row.id,
    question: row.question,
    askedAt: clockTimeOf(askedAtMs),
    askedAtMs,
    answer: row.answer,
    answeredAt: clockTimeOf(answeredAtMs),
    answeredAtMs,
    sources: row.sources ?? [],
    access: row.access ?? undefined,
    sourceAccess: row.source_access ?? undefined,
    model: row.model,
  }
}

const groupColumn = (groupId: string) => (groupId === UNCATEGORIZED_ID ? null : groupId)

// Turns a Supabase error into a thrown Error. Code 23505 is "unique violation".
function check(error: PostgrestError | null, duplicateIsGroupName = false) {
  if (!error) return
  if (duplicateIsGroupName && error.code === '23505') throw new DuplicateGroupNameError(error.message)
  throw new Error(error.message)
}

// ---- reading ----------------------------------------------------------------------------

export interface Lists {
  groups: ChatGroup[]
  chats: ChatSummary[]
}

export async function fetchLists(): Promise<Lists> {
  const [groups, chats] = await Promise.all([
    supabase.from('chat_groups').select('id, name').order('created_at', { ascending: true }),
    supabase
      .from('chats')
      .select('id, group_id, title, pinned, updated_at')
      .order('updated_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(CHAT_LIMIT),
  ])
  check(groups.error)
  check(chats.error)
  return {
    groups: ((groups.data ?? []) as GroupRow[]).map((g) => ({ id: g.id, name: g.name })),
    chats: ((chats.data ?? []) as ChatRow[]).map(chatFrom),
  }
}

// One chat by id, or null when it does not exist or belongs to someone else (the database
// cannot tell the two apart, which is the point).
export async function fetchChat(id: string): Promise<ChatSummary | null> {
  const { data, error } = await supabase
    .from('chats')
    .select('id, group_id, title, pinned, updated_at')
    .eq('id', id)
    .maybeSingle()
  check(error)
  return data ? chatFrom(data as ChatRow) : null
}

export async function fetchMessages(chatId: string): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, question, answer, sources, access, source_access, model, asked_at, answered_at')
    .eq('chat_id', chatId)
    .order('asked_at', { ascending: true })
  check(error)
  return ((data ?? []) as MessageRow[]).map(messageFrom)
}

// ---- writing chats and messages ------------------------------------------------------------

export async function insertChat(chat: { id: string; title: string; groupId: string; pinned: boolean }) {
  const { error } = await supabase
    .from('chats')
    .insert({ id: chat.id, title: chat.title, group_id: groupColumn(chat.groupId), pinned: chat.pinned })
  // 23505 means an earlier try did reach the database (the reply was lost), so Retry can go on.
  if (error && error.code === '23505') return
  check(error)
}

export interface ChatPatch {
  title?: string
  pinned?: boolean
  groupId?: string
  /** also marks the chat as active now (moving a chat does; renaming and pinning do not) */
  touch?: boolean
}

export async function updateChatRow(id: string, patch: ChatPatch) {
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title
  if (patch.pinned !== undefined) row.pinned = patch.pinned
  if (patch.groupId !== undefined) row.group_id = groupColumn(patch.groupId)
  if (patch.touch) row.updated_at = new Date().toISOString()
  const { error } = await supabase.from('chats').update(row).eq('id', id)
  check(error)
}

// Messages are deleted with their chat (ON DELETE CASCADE).
export async function removeChat(id: string) {
  const { error } = await supabase.from('chats').delete().eq('id', id)
  check(error)
}

// Deletes many chats. The ids go in small batches so the request address never gets too long.
// If one batch fails the error is thrown and the store reads the lists again from the database.
export async function removeChats(ids: string[]) {
  const BATCH = 100
  for (let i = 0; i < ids.length; i += BATCH) {
    const { error } = await supabase.from('chats').delete().in('id', ids.slice(i, i + BATCH))
    check(error)
  }
}

export async function insertMessage(chatId: string, m: ChatMessage) {
  if (m.answer === null) throw new Error('A message is saved only after its answer arrived.')
  const { error } = await supabase.from('messages').insert({
    id: m.id,
    chat_id: chatId,
    question: m.question,
    answer: m.answer,
    sources: m.sources,
    access: m.access ?? null,
    source_access: m.sourceAccess ?? {},
    model: m.model,
    asked_at: new Date(m.askedAtMs).toISOString(),
    answered_at: new Date(m.answeredAtMs ?? Date.now()).toISOString(),
  })
  // 23505 on the primary key means an earlier try of this same message did reach the database.
  if (error && error.code === '23505') return
  check(error)
}

// ---- writing groups -----------------------------------------------------------------------------

export async function insertGroup(id: string, name: string) {
  const { error } = await supabase.from('chat_groups').insert({ id, name })
  check(error, true)
}

export async function renameGroupRow(id: string, name: string) {
  const { error } = await supabase.from('chat_groups').update({ name }).eq('id', id)
  check(error, true)
}

// The chats of a deleted group keep existing: the database sets their group_id to null.
export async function removeGroup(id: string) {
  const { error } = await supabase.from('chat_groups').delete().eq('id', id)
  check(error)
}
