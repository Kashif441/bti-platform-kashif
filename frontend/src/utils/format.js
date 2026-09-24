export const formatDate = (iso) => {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
export const formatDateOnly = (iso) => {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
export const formatBytes = (bytes) => {
  if (!bytes) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}
export const riskBandClass = (band) => ({
  CRITICAL: 'badge-critical', HIGH: 'badge-high', MEDIUM: 'badge-medium', LOW: 'badge-low'
}[band?.toUpperCase()] || 'badge-low')

export const riskColor = (band) => ({
  CRITICAL: '#dc2626', HIGH: '#ea580c', MEDIUM: '#ca8a04', LOW: '#16a34a'
}[band?.toUpperCase()] || '#16a34a')

export const scoreColor = (score) => {
  if (score >= 80) return '#dc2626'
  if (score >= 60) return '#ea580c'
  if (score >= 40) return '#ca8a04'
  return '#16a34a'
}
