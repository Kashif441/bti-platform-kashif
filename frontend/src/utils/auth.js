// Decode JWT payload without a library (simple base64 decode)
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
  return payload?.role || payload?.roles?.[0] || 'analyst';
}

export function hasRole(requiredRoles) {
  const role = getUserRole();
  return requiredRoles.includes(role);
}
