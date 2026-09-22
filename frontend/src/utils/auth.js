// src/utils/auth.js
// Decode JWT payload without an external library (simple base64 decode)

export function getTokenPayload() {
  const token = localStorage.getItem('bti_token');
  if (!token) return null;
  try {
    const payload = token.split('.')[1];
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
}

export function getUserRole() {
  const payload = getTokenPayload();
  // Returns user role ('admin', 'analyst', 'manager', 'team_lead', 'compliance')
  return payload?.role || payload?.roles?.[0] || 'admin';
}

export function hasRole(requiredRoles) {
  if (!requiredRoles || requiredRoles.length === 0) return true;
  const role = getUserRole();
  return requiredRoles.includes(role);
}
