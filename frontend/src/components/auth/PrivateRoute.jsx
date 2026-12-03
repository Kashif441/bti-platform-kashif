import { Navigate, useLocation } from 'react-router-dom'
import { isAuthenticated, hasRole, getUser } from '../../utils/auth'

const SETUP_PATHS = ['/setup-security-questions', '/setup-totp']

export default function PrivateRoute({ children, roles }) {
  const location = useLocation()

  if (!isAuthenticated()) return <Navigate to="/login" replace />

  const user = getUser()
  if (roles && !hasRole(roles)) {
    return <Navigate to={user?.role === 'employee' ? '/storage' : '/dashboard'} replace />
  }

  // Security questions + authenticator are mandatory for every role — no skipping
  // by navigating straight to another URL once logged in.
  if (user && !SETUP_PATHS.includes(location.pathname)) {
    if (!user.security_questions_set) return <Navigate to="/setup-security-questions" replace />
    if (!user.totp_enabled)           return <Navigate to="/setup-totp" replace />
  }

  return children
}
