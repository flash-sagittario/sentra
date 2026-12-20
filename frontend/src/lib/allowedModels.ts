import { useEffect, useState } from 'react'
import type { ModelId } from '../types/chat'
import { apiFetch } from './api'

// Which access models the backend allows right now. The backend decides (APP_ENV and ALLOW_MODEL_A)
// and reports the list in GET /health, so the picker never offers a model the server would refuse.
// The person's choice is kept in sessionStorage: it survives a reload in the same tab and starts
// again on C in a new tab. One choice for every chat.

const ALL_MODELS: ModelId[] = ['A', 'B', 'C']
// Used when /health cannot be read: the models that are always allowed.
const FALLBACK_MODELS: ModelId[] = ['B', 'C']
const DEFAULT_MODEL: ModelId = 'C'
const HEALTH_TIMEOUT_MS = 5_000
// A failed /health is not asked again for this long, so a stopped backend is not hit on every mount.
const FAILURE_CACHE_MS = 30_000
const STORAGE_KEY = 'sentra.model'

export function isModelId(value: unknown): value is ModelId {
  return value === 'A' || value === 'B' || value === 'C'
}

interface Result {
  models: ModelId[]
  /** false when /health could not be read and the fallback list is used */
  ok: boolean
  at: number
}

let current: Result | null = null
let pending: Promise<Result> | null = null

async function fetchAllowed(): Promise<Result> {
  try {
    const res = await apiFetch('/health', { timeoutMs: HEALTH_TIMEOUT_MS })
    if (!res.ok) throw new Error(`Health check failed with status ${res.status}`)
    const body = await res.json()
    const listed: unknown[] = Array.isArray(body?.models) ? body.models : []
    // Keep the fixed A, B, C order whatever order the server lists them in.
    const models = ALL_MODELS.filter((m) => listed.includes(m))
    if (models.length === 0) throw new Error('Health check listed no usable model')
    return { models, ok: true, at: Date.now() }
  } catch {
    return { models: FALLBACK_MODELS, ok: false, at: Date.now() }
  }
}

// One request is shared by every caller. A good answer is kept until the page reloads; a failed one
// is kept for FAILURE_CACHE_MS.
export function loadAllowedModels(): Promise<Result> {
  if (current && (current.ok || Date.now() - current.at < FAILURE_CACHE_MS)) return Promise.resolve(current)
  if (!pending) {
    pending = fetchAllowed().then((result) => {
      current = result
      pending = null
      return result
    })
  }
  return pending
}

/** The models the picker may offer. `loaded` turns true once /health answered or failed. */
export function useAllowedModels(): { models: ModelId[]; loaded: boolean } {
  const [state, setState] = useState<{ models: ModelId[]; loaded: boolean }>(() =>
    current ? { models: current.models, loaded: true } : { models: FALLBACK_MODELS, loaded: false },
  )
  useEffect(() => {
    let alive = true
    loadAllowedModels().then((result) => {
      if (alive) setState({ models: result.models, loaded: true })
    })
    return () => {
      alive = false
    }
  }, [])
  return state
}

/** The choice kept for this tab, or C when there is none or it is not a model. */
export function readStoredModel(): ModelId {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY)
    return isModelId(stored) ? stored : DEFAULT_MODEL
  } catch {
    return DEFAULT_MODEL
  }
}

export function storeModel(model: ModelId) {
  try {
    sessionStorage.setItem(STORAGE_KEY, model)
  } catch {
    // Storage is blocked: the choice simply is not kept.
  }
}
