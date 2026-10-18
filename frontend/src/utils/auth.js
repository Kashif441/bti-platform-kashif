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

// Role hierarchy: admin > it_head > manager > team_lead > analyst > employee
export const ROLES = {
  ADMIN: 'admin',
  IT_HEAD: 'it_head',
  MANAGER: 'manager',
  TEAM_LEAD: 'team_lead',
  ANALYST: 'analyst',
  EMPLOYEE: 'employee',
}

const ROLE_HIERARCHY = { admin: 6, it_head: 5, manager: 4, team_lead: 3, analyst: 2, employee: 1 }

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
  admin:     'Administrator',
  it_head:   'IT Head',
  manager:   'Manager',
  team_lead: 'Team Lead',
  analyst:   'SOC Analyst',
  employee:  'Employee',
}[role] || role)

export const getRoleColor = (role) => ({
  admin:     'badge-critical',
  it_head:   'badge-purple',
  manager:   'badge-blue',
  team_lead: 'badge-medium',
  analyst:   'badge-low',
  employee:  'badge-green',
}[role] || 'badge-blue')
