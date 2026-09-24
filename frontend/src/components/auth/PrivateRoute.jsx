import { Navigate } from 'react-router-dom'
import { isAuthenticated, hasRole } from '../../utils/auth'

export default function PrivateRoute({ children, roles }) {
  if (!isAuthenticated()) return <Navigate to="/login" replace />
  if (roles && !hasRole(roles)) return <Navigate to="/dashboard" replace />
  return children
}
