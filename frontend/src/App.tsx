import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Route, Routes, useSearchParams } from 'react-router'
import { roleFrom } from './lib/role'
import { VIEW_PATHS } from './lib/routes'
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

  return <Chat session={session} view={view} />
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  if (loading) return null

  // Signed out: sign-in at any URL. The URL is left alone, so after login the user lands on the page they typed.
  if (!session) return <SignIn />

  return (
    <Routes>
      <Route path={VIEW_PATHS.chat} element={<ChatRoute session={session} view="chat" />} />
      <Route path={VIEW_PATHS.all} element={<ChatRoute session={session} view="all" />} />
      <Route path={VIEW_PATHS.upload} element={<ChatRoute session={session} view="upload" adminOnly />} />
      <Route path={VIEW_PATHS.audit} element={<ChatRoute session={session} view="audit" adminOnly />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

export default App
