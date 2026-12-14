// Time helpers for saved chats. Messages are saved with a full timestamp; the bubbles show HH:MM.

// 24 hour HH:MM in the person's own time zone, the same format as clockTime() in ui.ts.
export function clockTimeOf(ms: number) {
  return new Date(ms).toTimeString().slice(0, 5)
}
