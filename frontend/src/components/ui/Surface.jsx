import { AlertTriangle, CheckCircle2, X } from 'lucide-react'
import { CARD_SHADOW } from '../../utils/ui'

export function Card({ icon: Icon, iconColor = '#64748b', title, right, children, bodyClass = 'px-5 py-4', className = '' }) {
  return (
    <div className={`bg-white rounded-2xl overflow-hidden ${className}`} style={{ boxShadow: CARD_SHADOW }}>
      {title && (
        <div className="flex items-center gap-2 px-5 py-3.5 flex-wrap" style={{ borderBottom: '1px solid #f1f5f9' }}>
          {Icon && <Icon size={13} style={{ color: iconColor }} />}
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#475569' }}>{title}</span>
          {right && <div className="ml-auto flex items-center gap-2 flex-wrap">{right}</div>}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </div>
  )
}

export function StatTile({ label, value, sub, color = '#0f172a', bg = '#f1f5f9', loading }) {
  return (
    <div className="bg-white rounded-2xl px-4 py-3.5 flex items-center gap-3" style={{ boxShadow: CARD_SHADOW }}>
      <div className="min-w-10 h-10 px-2 rounded-xl flex items-center justify-center shrink-0" style={{ background: bg }}>
        <span className="text-base font-bold" style={{ color }}>{loading ? '…' : value}</span>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold" style={{ color: '#334155' }}>{label}</p>
        {sub && <p className="text-[11px] truncate" style={{ color: '#94a3b8' }}>{sub}</p>}
      </div>
    </div>
  )
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="py-10 text-center">
      {Icon && (
        <div className="w-11 h-11 rounded-2xl mx-auto mb-3 flex items-center justify-center" style={{ background: '#f1f5f9' }}>
          <Icon size={20} style={{ color: '#94a3b8' }} />
        </div>
      )}
      {title && <p className="text-sm font-semibold" style={{ color: '#334155' }}>{title}</p>}
      {children && <p className="text-xs mt-1 max-w-md mx-auto" style={{ color: '#94a3b8' }}>{children}</p>}
    </div>
  )
}

export function Banner({ kind = 'error', children, onClose }) {
  const s = kind === 'success'
    ? { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0', Icon: CheckCircle2 }
    : kind === 'warning'
      ? { bg: '#fffbeb', color: '#b45309', border: '#fde68a', Icon: AlertTriangle }
      : { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca', Icon: AlertTriangle }
  return (
    <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
      <s.Icon size={14} className="shrink-0" />
      <span className="flex-1">{children}</span>
      {onClose && <button onClick={onClose} className="p-0.5 rounded"><X size={13} /></button>}
    </div>
  )
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: '#f1f5f9' }}>
      {options.map(o => {
        const [key, label] = Array.isArray(o) ? o : [o, o]
        return (
          <button key={key} onClick={() => onChange(key)}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${value === key ? 'bg-white shadow-sm' : ''}`}
            style={{ color: value === key ? '#0f172a' : '#94a3b8' }}>
            {label}
          </button>
        )
      })}
    </div>
  )
}
