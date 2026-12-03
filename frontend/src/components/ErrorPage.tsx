import { Link } from 'react-router'
import usePageTitle from '../hooks/usePageTitle'
import BrandLockup from './BrandLockup'
import DotsBackground from './DotsBackground'

type ErrorPageProps = {
  code: string // three characters, the middle one is drawn in the primary colour
  tabTitle: string // browser tab title, "| Sentra" is added
  title: string
  lead: string
}

const BUTTON =
  'h-12 px-7 inline-flex items-center justify-center rounded-full border font-ui font-semibold text-lead no-underline cursor-pointer [transition:border-color_0.15s,background-color_0.15s,transform_0.1s] active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-app-text motion-reduce:transition-none'

// Standalone full-screen error page (no sidebar, no navbar). 404 and 403 are thin wrappers around this.
export default function ErrorPage({ code, tabTitle, title, lead }: ErrorPageProps) {
  usePageTitle(`${tabTitle} | Sentra`)

  return (
    <div className="relative min-h-[100dvh] flex flex-col bg-app-bg text-app-text font-ui antialiased pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] scheme-dark">
      <DotsBackground />

      <Link
        to="/"
        aria-label="Sentra, back to chat"
        className="fixed z-10 inline-flex items-center text-app-text no-underline [left:44px] max-xs:[left:24px] [top:calc(env(safe-area-inset-top,0px)+28px)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:rounded-md focus-visible:outline-app-text"
      >
        <BrandLockup />
      </Link>

      <main className="relative flex-1 flex items-center justify-center px-6 pt-24 pb-12 max-xs:pt-[88px] max-xs:pb-10">
        <div className="flex flex-col items-center text-center w-full max-w-[560px]">
          <p
            className="m-0 mb-5 font-display font-semibold leading-none tracking-[0.14em] pl-[0.14em] [font-size:clamp(104px,26vw,208px)] max-xs:[font-size:clamp(120px,36vw,160px)] max-xs:tracking-[0.1em] max-xs:pl-[0.1em] max-xs:whitespace-nowrap"
            aria-hidden="true"
          >
            {code[0]}
            <span className="text-app-primary">{code[1]}</span>
            {code.slice(2)}
          </p>
          <h1 className="m-0 mb-2.5 font-bold text-page leading-tight tracking-[-0.01em] max-xs:text-2xl">{title}</h1>
          <p className="m-0 mb-8 text-app-text-dim text-lead leading-normal max-xs:text-sm">{lead}</p>
          <div className="flex flex-wrap justify-center gap-3 max-xs:flex-col max-xs:items-stretch max-xs:w-full max-xs:max-w-[320px] max-xs:mx-auto">
            <Link to="/" className={`${BUTTON} border-transparent bg-app-primary/18 text-app-text hover:bg-app-primary/30`}>
              Back to chat
            </Link>
          </div>
        </div>
      </main>
    </div>
  )
}
