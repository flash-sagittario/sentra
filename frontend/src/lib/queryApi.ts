import type { ModelId } from '../types/chat'
import { apiFetch, RequestTimeoutError, ServerUnreachableError } from './api'

// TODO: confirm this matches NO_INFO_REPLY in the backend (main.py). Sources are hidden
// when the answer contains it. The text below is the one used in the mockup.
export const NO_INFO_REPLY = 'I could not find this in the documents available to your role.'
export const REQUEST_FAILED_REPLY = 'Something went wrong. Try again.'
export const REQUEST_TIMEOUT_REPLY = 'This is taking longer than usual.'
export const SERVER_UNREACHABLE_REPLY = "Cannot reach the server at the moment."
export const MODEL_NOT_AVAILABLE_REPLY = 'This model is not available.'
// How long a question may wait for its answer before the request is stopped.
export const QUERY_TIMEOUT_MS = 30_000

// The backend refuses a question it will not process (for example one over the length limit)
// with a 422 and a readable message. The message is safe to show to the person.
export class QueryRejectedError extends Error {}

// The backend does not accept the chosen model (400) or has switched it off (403). Asking again with
// the same model would fail the same way, so there is no Retry.
export class ModelNotAvailableError extends Error {}
// The two details the backend sends for it (main.py resolve_model). Other 400 and 403 answers, such as
// a 403 passed on from the database, are ordinary failures.
const MODEL_ERROR_DETAILS = ["Invalid 'model' field", 'Model not available']

export interface QueryChunk {
  filename?: string | null
}

export interface QueryResult {
  answer: string
  chunks: QueryChunk[]
  /** the model the backend actually ran; the chip shows this */
  model_used?: string
}

// `model` is the access model chosen in the picker. Left out, the backend uses its ACCESS_MODEL default.
export async function askQuery(query: string, model?: ModelId): Promise<QueryResult> {
  const res = await apiFetch('/query', {
    method: 'POST',
    body: JSON.stringify(model ? { query, model } : { query }),
    timeoutMs: QUERY_TIMEOUT_MS,
  })
  if (res.status === 422) {
    // FastAPI's own validation errors send a list here; only a plain string is ours to show.
    const body = await res.json().catch(() => null)
    if (typeof body?.detail === 'string') throw new QueryRejectedError(body.detail)
  }
  if (res.status === 400 || res.status === 403) {
    const body = await res.json().catch(() => null)
    if (MODEL_ERROR_DETAILS.includes(body?.detail)) throw new ModelNotAvailableError(body.detail)
  }
  if (!res.ok) throw new Error(`Query failed with status ${res.status}`)
  return res.json()
}

export interface QueryFailure {
  /** the text shown in the answer bubble: always our own sentence, never a raw error */
  answer: string
  /** false when sending the same question again would fail the same way */
  retryable: boolean
}

// Turns whatever askQuery threw into the sentence the person sees and whether Retry makes sense.
export function failureOf(err: unknown): QueryFailure {
  if (err instanceof QueryRejectedError) return { answer: err.message, retryable: false }
  if (err instanceof ModelNotAvailableError) return { answer: MODEL_NOT_AVAILABLE_REPLY, retryable: false }
  if (err instanceof RequestTimeoutError) return { answer: REQUEST_TIMEOUT_REPLY, retryable: true }
  if (err instanceof ServerUnreachableError) return { answer: SERVER_UNREACHABLE_REPLY, retryable: true }
  return { answer: REQUEST_FAILED_REPLY, retryable: true }
}

// The backend ends a normal answer with "\n\nSources: a.pdf, b.pdf" (written by code in
// prompts.py, listing only the files the model said it used). Only a block at the very end
// counts, so the word "Sources:" in the middle of an answer is never cut.
const SOURCES_TAIL = /\n\nSources:[ \t]*([^\n]+?)\s*$/

export interface SplitAnswer {
  text: string
  sources: string[]
}

// Splits the answer into the text to show and the files it relied on. No Sources block means
// no sources: the backend already lists every retrieved file itself when the model gives no
// usable USED line, so showing retrieved files here would show files the answer did not use.
export function splitAnswer(answer: string): SplitAnswer {
  if (answer.includes(NO_INFO_REPLY)) return { text: answer, sources: [] }
  const match = SOURCES_TAIL.exec(answer)
  if (!match) return { text: answer, sources: [] }
  const names = match[1].split(',').map((n) => n.trim()).filter(Boolean)
  return { text: answer.slice(0, match.index).trimEnd(), sources: [...new Set(names)] }
}
