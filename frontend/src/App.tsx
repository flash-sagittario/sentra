import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { roleFrom } from './lib/role'
import { CHAT_ROUTE, LOGIN_PATH, safeNext, VIEW_PATHS } from './lib/routes'
import { supabase } from './lib/supabase'
import Chat from './pages/Chat'
import Forbidden from './pages/Forbidden'
import NotFound from './pages/NotFound'
import QueryTest from './pages/QueryTest'
import SignIn from './pages/SignIn'
import type { View } from './types/chat'

// Every page that Chat shows goes through this one component. Keeping the same element for all of
// them means going between "/" and "/upload" does not remount Chat, so open chats are not lost.
function ChatRoute({ session, view, adminOnly = false }: { session: Session; view: View; adminOnly?: boolean }) {
  const [params] = useSearchParams()

  // The route guard: only Admin passes. The 403 shows at the typed URL, no redirect.
  if (adminOnly && roleFrom(session) !== 'admin') return <Forbidden />

  // Dev only: /?view=test shows the query test page, as before.
  if (import.meta.env.DEV && view === 'chat' && params.get('view') === 'test') return <QueryTest />

  // key: if another tab signs in as a different person, Chat starts again instead of keeping the
  // first person's chats on screen.
  return <Chat key={session.user.id} session={session} view={view} />
}

// Signed out: every URL except /login goes to /login. The page the user typed travels in ?next=, so after
// login they land there. keepNext is false after a sign-out in this tab, so the next person on this
// computer starts at "/" and not on the page the last person left open.
function ToLogin({ keepNext }: { keepNext: boolean }) {
  const { pathname, search } = useLocation()
  const target = pathname + search
  const to = keepNext && target !== VIEW_PATHS.chat ? `${LOGIN_PATH}?next=${encodeURIComponent(target)}` : LOGIN_PATH
  return <Navigate to={to} replace />
}

// Signed in and opened /login (or just signed in on it): go to ?next= if it is a safe path, else "/".
function LoginRedirect() {
  const [params] = useSearchParams()
  return <Navigate to={safeNext(params.get('next'))} replace />
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  // True once this tab has had a session. After that, being signed out means the user signed out.
  const [signedInBefore, setSignedInBefore] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (data.session) setSignedInBefore(true)
      setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      if (newSession) setSignedInBefore(true)
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  if (loading) return null

  if (!session) {
    return (
      <Routes>
        <Route path={LOGIN_PATH} element={<SignIn />} />
        <Route path="*" element={<ToLogin keepNext={!signedInBefore} />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route path={LOGIN_PATH} element={<LoginRedirect />} />
      <Route path={VIEW_PATHS.chat} element={<ChatRoute session={session} view="chat" />} />
      <Route path={CHAT_ROUTE} element={<ChatRoute session={session} view="chat" />} />
      <Route path={VIEW_PATHS.all} element={<ChatRoute session={session} view="all" />} />
      <Route path={VIEW_PATHS.upload} element={<ChatRoute session={session} view="upload" adminOnly />} />
      <Route path={VIEW_PATHS.audit} element={<ChatRoute session={session} view="audit" adminOnly />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

export default App
