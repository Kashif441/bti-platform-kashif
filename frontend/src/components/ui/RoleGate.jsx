import { hasRole, hasMinRole } from '../../utils/auth'

export default function RoleGate({ roles, minRole, fallback = null, children }) {
  if (minRole && !hasMinRole(minRole)) return fallback
  if (roles && !hasRole(roles)) return fallback
  return children
}
