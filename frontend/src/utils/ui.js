export const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

export const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}

export const bandOf = (s) => s >= 80 ? 'CRITICAL' : s >= 60 ? 'HIGH' : s >= 40 ? 'MEDIUM' : 'LOW'

export const apiError = (e, fallback) => {
  const d = e?.response?.data?.detail
  if (Array.isArray(d)) return d.map(x => x.msg).join('; ') || fallback
  return typeof d === 'string' ? d : fallback
}
