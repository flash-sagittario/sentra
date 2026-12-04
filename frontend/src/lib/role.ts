import type { Session } from '@supabase/supabase-js'
import type { AppRole } from '../types/chat'

const ROLES: AppRole[] = ['admin', 'hr', 'legal', 'employee']

// Same source the backend trusts: app_metadata.role. Unknown values get the least access.
export function roleFrom(session: Session): AppRole {
  const role = session.user.app_metadata?.role
  return ROLES.includes(role) ? (role as AppRole) : 'employee'
}
