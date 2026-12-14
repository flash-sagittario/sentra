// Page texture shared by the chat area and the composer strip, so the composer and its
// top fade blend into the page. Kept as literal class strings so Tailwind can see them.
export const HATCH =
  '[background-image:repeating-linear-gradient(45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_1px,transparent_1px,transparent_3px),repeating-linear-gradient(-45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_1px,transparent_1px,transparent_3px)]'

export const HATCH_BEFORE =
  'before:[background-image:repeating-linear-gradient(45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_1px,transparent_1px,transparent_3px),repeating-linear-gradient(-45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_1px,transparent_1px,transparent_3px)]'

export const HATCH_AFTER =
  'after:[background-image:repeating-linear-gradient(45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_1px,transparent_1px,transparent_3px),repeating-linear-gradient(-45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_1px,transparent_1px,transparent_3px)]'

// Soft fade under the navbar: messages dissolve into the page instead of being cut off, the mirror
// of the composer's top fade. It stops before the chat scrollbar (--sbw is set by ChatPane).
// FADE_BELOW has no position class, so a sticky bar can use it too.
export const FADE_BELOW = `after:pointer-events-none after:absolute after:top-full after:right-[var(--sbw,0px)] after:left-0 after:z-1 after:h-7 after:bg-app-bg after:bg-fixed after:[mask-image:linear-gradient(black,transparent)] ${HATCH_AFTER}`
export const NAV_FADE = `relative ${FADE_BELOW}`

// Thin dark scrollbar, the same as the chat message area.
export const THIN_SCROLLBAR = '[scrollbar-color:var(--color-app-raised)_transparent] [scrollbar-width:thin]'

// Added to the composer only while it moves between the centred and bottom positions.
export const LIFT_TRANSITION = 'transition-transform duration-350 ease-lift'

export function clockTime() {
  return new Date().toTimeString().slice(0, 5)
}
