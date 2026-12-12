// Placeholder for the chat list while the person's chats load from Supabase. It copies the real
// list: a group heading (title and chevron) followed by chat rows (the small dot and a title).
// The real "Pinned" group is left out, because nothing is known about pins yet. Same sizes as
// Sidebar's GroupHeading and ChatRow, so the real list replaces it without the sidebar jumping.
// Each group pulses as a whole; with reduced motion on it stays still and slightly dimmed.
const PULSE = 'motion-safe:animate-skeleton-pulse motion-reduce:opacity-80'

function Bar({ className }: { className: string }) {
  return <i aria-hidden="true" className={`block flex-none rounded-md bg-app-raised ${className}`} />
}

function Group({ title, rows }: { title: string; rows: string[] }) {
  return (
    <div aria-hidden="true" className={PULSE}>
      <div className="mt-1 mb-0.5 flex h-9 items-center gap-1 pr-2 pl-2.5">
        <Bar className={`h-3.5 ${title}`} />
        <i className="ml-auto block size-4 flex-none rounded bg-app-raised" />
      </div>
      {rows.map((width, i) => (
        <div key={i} className="mb-0.5 flex h-[34px] items-center gap-2 pr-1 pl-3.5">
          <i className="block size-[5px] flex-none rounded-full bg-app-border" />
          <Bar className={`h-3 ${width}`} />
        </div>
      ))}
    </div>
  )
}

export default function SidebarSkeleton() {
  return (
    <>
      <span role="status" className="sr-only">
        Loading chats
      </span>
      <Group title="w-24" rows={['w-[72%]', 'w-[54%]', 'w-[64%]']} />
      <Group title="w-[70px]" rows={['w-[60%]', 'w-[78%]', 'w-[48%]']} />
      <Group title="w-[104px]" rows={['w-[66%]', 'w-[52%]']} />
    </>
  )
}
