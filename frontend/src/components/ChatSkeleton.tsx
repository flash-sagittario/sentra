// Placeholder shown in the message area while an older chat is being loaded (from the sidebar
// or from a pasted link). It copies the real shapes: the "Today" chip of MessageList, the user
// bubble of UserBubble and the answer bubble of AnswerBubble (round avatar, tail, header row,
// time row). It sits in the same centred column as MessageList (max width 190), so the real
// messages replace it without the page jumping.
//
// Each block pulses as a whole (the mockup's soft pulse, see --animate-skeleton-pulse in
// index.css). For people who asked their system for reduced motion the pulse is replaced by
// a still, slightly dimmed block. ChatPane bottom-aligns this column, like a long chat that
// is scrolled to its latest message.
//
// The column adapts to the window height, so the top is never cut and the "Today" chip stays
// visible. It always ends with the same three bubbles at the bottom; the rest depends on height:
//   841px and taller : long question and long answer above them (fills a phone or a big screen)
//   770px to 840px   : a shorter question and answer above them (fills a typical laptop window)
//   769px and shorter: nothing above them
const TALL_ONLY = '[@media(max-height:840px)]:hidden'
const MID_ONLY = '[@media(min-height:841px)]:hidden [@media(max-height:769px)]:hidden'
const PULSE = 'motion-safe:animate-skeleton-pulse motion-reduce:opacity-80'

function Bar({ className }: { className: string }) {
  return <i aria-hidden="true" className={`block rounded-md ${className}`} />
}

// One line of text. The height is the line height of the text it stands for, so the bubble
// ends up the same height as a real one (answers use leading-6, questions the 21px default).
function Line({ width, height, tone }: { width: string; height: string; tone: string }) {
  return (
    <div className={`flex items-center ${height}`}>
      <Bar className={`h-3 ${width} ${tone}`} />
    </div>
  )
}

function DateChip() {
  return (
    <div aria-hidden="true" className={`self-center rounded-[10px] bg-app-hover px-3 py-1.5 ${PULSE}`}>
      <Bar className="my-[3px] h-2.5 w-14 bg-app-border" />
    </div>
  )
}

function UserPlaceholder({ width, lines, className = '' }: { width: string; lines: string[]; className?: string }) {
  const tone = 'bg-app-primary/30'
  return (
    <div aria-hidden="true" className={`flex justify-end ${PULSE} ${className}`}>
      <div className={`max-w-[86%] min-w-0 rounded-[18px_18px_4px_18px] border border-app-primary/35 bg-app-user-bubble px-3.5 pt-2.5 pb-1.5 ${width}`}>
        {lines.map((w, i) => (
          <Line key={i} width={w} height="h-[21px]" tone={tone} />
        ))}
        <div className="mt-1 flex h-4 items-center">
          <Bar className={`ml-auto h-2 w-8.5 ${tone}`} />
        </div>
      </div>
    </div>
  )
}

function AnswerPlaceholder({ width, paragraphs, className = '' }: { width: string; paragraphs: string[][]; className?: string }) {
  const tone = 'bg-app-border'
  return (
    <div aria-hidden="true" className={`flex items-start gap-2 ${PULSE} ${className}`}>
      <div className="size-8 flex-none rounded-full bg-app-raised" />
      <div className={`relative min-w-0 rounded-[4px_14px_14px_14px] bg-app-hover px-3.5 pt-2.5 pb-2 ${width}`}>
        <i className="absolute top-0 -left-[7px] h-3 w-2 bg-app-hover [clip-path:polygon(100%_0,0_0,100%_100%)]" />
        <div className="mb-1.5 flex h-[21px] items-center justify-between gap-4">
          <Bar className={`h-3 w-16 ${tone}`} />
          <Bar className={`h-2 w-20 ${tone}`} />
        </div>
        {paragraphs.map((lines, p) => (
          <div key={p} className={p === paragraphs.length - 1 ? '' : 'mb-3'}>
            {lines.map((w, i) => (
              <Line key={i} width={w} height="h-6" tone={tone} />
            ))}
          </div>
        ))}
        <div className="mt-2 flex h-4 items-center">
          <Bar className={`ml-auto h-2 w-8.5 ${tone}`} />
        </div>
      </div>
    </div>
  )
}

export default function ChatSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-190 flex-col gap-3.5">
      <span role="status" className="sr-only">
        Loading messages
      </span>
      <DateChip />
      <UserPlaceholder width="w-[46%]" lines={['w-full', 'w-[62%]']} className={TALL_ONLY} />
      <AnswerPlaceholder
        width="w-[min(calc(100%-40px),660px)]"
        paragraphs={[
          ['w-full', 'w-[96%]', 'w-[88%]'],
          ['w-full', 'w-[58%]'],
        ]}
        className={TALL_ONLY}
      />
      <UserPlaceholder width="w-[34%]" lines={['w-[88%]']} className={MID_ONLY} />
      <AnswerPlaceholder
        width="w-[min(calc(100%-40px),560px)]"
        paragraphs={[['w-full', 'w-[92%]', 'w-[66%]']]}
        className={MID_ONLY}
      />
      <UserPlaceholder width="w-[38%]" lines={['w-[84%]']} />
      <AnswerPlaceholder width="w-[min(calc(100%-40px),480px)]" paragraphs={[['w-full', 'w-[90%]', 'w-[55%]']]} />
      <UserPlaceholder width="w-[52%]" lines={['w-full', 'w-[40%]']} />
    </div>
  )
}
