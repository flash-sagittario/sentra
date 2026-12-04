import type { View } from '../types/chat'

// One place for the URL of each page that Chat shows.
export const VIEW_PATHS: Record<View, string> = {
  chat: '/',
  all: '/all',
  upload: '/upload',
  audit: '/audit',
}
