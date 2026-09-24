import { riskBandClass } from '../../utils/format'

export function RiskBadge({ band }) {
  return (
    <span className={`${riskBandClass(band)} px-2 py-0.5 rounded-full text-[10px] font-bold`}>
      {band || '—'}
    </span>
  )
}

export function StatusBadge({ status }) {
  const cls = {
    open: 'badge-high', investigating: 'badge-medium',
    closed: 'badge-gray',
    pending: 'badge-medium', sent: 'badge-low', failed: 'badge-critical',
    active: 'badge-low', inactive: 'badge-gray',
  }[status?.toLowerCase()] || 'badge-blue'
  return <span className={`${cls} px-2 py-0.5 rounded-full text-[10px] font-bold`}>{status}</span>
}
