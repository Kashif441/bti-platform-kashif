export const getToken = () => localStorage.getItem('bti_token')
export const getUser = () => {
  try { return JSON.parse(localStorage.getItem('bti_user') || 'null') } catch { return null }
}
export const setAuth = (token, user) => {
  localStorage.setItem('bti_token', token)
  localStorage.setItem('bti_user', JSON.stringify(user))
}
export const clearAuth = () => {
  localStorage.removeItem('bti_token')
  localStorage.removeItem('bti_user')
}
export const isAuthenticated = () => !!getToken()

// Role hierarchy: admin > it_head > analyst > employee
export const ROLES = {
  ADMIN: 'admin',
  IT_HEAD: 'it_head',
  ANALYST: 'analyst',
  EMPLOYEE: 'employee',
}

const ROLE_HIERARCHY = { admin: 4, it_head: 3, analyst: 2, employee: 1 }

export const hasRole = (requiredRoles) => {
  const user = getUser()
  if (!user) return false
  if (!requiredRoles || requiredRoles.length === 0) return true
  return requiredRoles.includes(user.role)
}

export const hasMinRole = (minRole) => {
  const user = getUser()
  if (!user) return false
  return (ROLE_HIERARCHY[user.role] || 0) >= (ROLE_HIERARCHY[minRole] || 0)
}

export const getRoleLabel = (role) => ({
  admin:    'Administrator',
  it_head:  'IT Head',
  analyst:  'SOC Analyst',
  employee: 'Employee',
}[role] || role)

export const getRoleColor = (role) => ({
  admin:    'badge-critical',
  it_head:  'badge-purple',
  analyst:  'badge-low',
  employee: 'badge-green',
}[role] || 'badge-blue')
