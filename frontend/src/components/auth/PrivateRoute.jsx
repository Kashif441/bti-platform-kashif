import { Navigate } from 'react-router-dom'
import { isAuthenticated, hasRole, getUser } from '../../utils/auth'

export default function PrivateRoute({ children, roles }) {
  if (!isAuthenticated()) return <Navigate to="/login" replace />
  if (roles && !hasRole(roles)) {
    const user = getUser()
    return <Navigate to={user?.role === 'employee' ? '/storage' : '/dashboard'} replace />
  }
  return children
}
