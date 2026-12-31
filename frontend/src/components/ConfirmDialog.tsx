import { useEffect } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  title: string
  body: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}

// Compact dialog, the same on all screen sizes: title with a divider, message, then small buttons.
export default function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel }: Props) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return createPortal(
    <div
      className="fixed inset-0 z-60 grid place-items-center p-5 bg-black/60 font-ui text-sm leading-normal text-app-text antialiased"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-100 bg-app-popup border border-app-border rounded-xl shadow-[0_10px_30px_rgba(0,0,0,0.6)]"
      >
        <h4 className="p-3.5 border-b border-app-border text-lg font-bold leading-[1.3]">{title}</h4>
        <p className="px-3.5 pt-3.5 pb-5.5 text-sm leading-[1.6] text-app-text-dim wrap-anywhere">{body}</p>
        <div className="flex justify-end gap-2 px-3.5 pb-3.5">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            className="h-8 px-3 rounded-lg border border-app-border text-label font-semibold cursor-pointer hover:bg-app-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-8 px-3 rounded-lg border border-app-error bg-transparent text-app-error text-label font-semibold cursor-pointer hover:bg-app-error/14 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-app-text"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
