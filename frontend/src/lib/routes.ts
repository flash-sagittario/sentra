import type { View } from '../types/chat'

// One place for the URL of each page that Chat shows.
export const VIEW_PATHS: Record<View, string> = {
  chat: '/',
  all: '/all',
  upload: '/upload',
  audit: '/audit',
}

// The sign-in page is not a Chat view, so it has its own constant.
export const LOGIN_PATH = '/login'

// ?next= says where to go after sign-in. Only a path on this site is accepted, so a crafted link cannot
// send someone to another website. Anything else, or the login page itself, falls back to "/".
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return VIEW_PATHS.chat
  if (next === LOGIN_PATH || next.startsWith(`${LOGIN_PATH}?`) || next.startsWith(`${LOGIN_PATH}/`)) return VIEW_PATHS.chat
  return next
}
