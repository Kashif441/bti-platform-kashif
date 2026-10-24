import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, ShieldAlert, FolderOpen, Search, RefreshCw } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge } from '../components/ui/Badge'
import api from '../api/client'
import { formatDate } from '../utils/format'

const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

const STATUS_STYLE = {
  OPEN:          { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  INVESTIGATING: { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  CLOSED:        { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}

const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4' },
}

export default function Incidents() {
  const [incidents, setIncidents] = useState([])
  const [filter, setFilter]       = useState('ALL')
  const [search, setSearch]       = useState('')
  const [loading, setLoading]     = useState(true)
  const navigate = useNavigate()

  const fetchIncidents = () => {
    api.get('/incidents')
      .then(r => setIncidents(r.data || []))
      .catch(() => setIncidents([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchIncidents() }, [])

  const counts = {
    ALL:          incidents.length,
    OPEN:         incidents.filter(i => i.status?.toUpperCase() === 'OPEN').length,
    INVESTIGATING:incidents.filter(i => i.status?.toUpperCase() === 'INVESTIGATING').length,
    CLOSED:       incidents.filter(i => i.status?.toUpperCase() === 'CLOSED').length,
  }

  const filtered = incidents
    .filter(i => filter === 'ALL' || i.status?.toUpperCase() === filter)
    .filter(i => !search.trim() || i.user_id?.toLowerCase().includes(search.toLowerCase()) || i.case_number?.toLowerCase().includes(search.toLowerCase()))

  const STAT_TILES = [
    { label: 'Total Cases',   value: counts.ALL,          color: '#0f172a', bg: '#f1f5f9' },
    { label: 'Open',          value: counts.OPEN,          color: '#dc2626', bg: '#fef2f2' },
    { label: 'Investigating', value: counts.INVESTIGATING, color: '#ea580c', bg: '#fff7ed' },
    { label: 'Closed',        value: counts.CLOSED,        color: '#16a34a', bg: '#f0fdf4' },
  ]

  return (
    <AppLayout title="Incident Management" subtitle="Case tracking and forensic investigation" onRefresh={fetchIncidents} loading={loading}>
      <div className="space-y-4">

        {/* ── Stat tiles ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {STAT_TILES.map(({ label, value, color, bg }) => (
            <div key={label} className="bg-white rounded-2xl px-4 py-3.5 flex items-center gap-3"
              style={{ boxShadow: CARD_SHADOW }}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: bg }}>
                <span className="text-base font-bold" style={{ color }}>{value}</span>
              </div>
              <span className="text-xs font-medium text-text-secondary">{label}</span>
            </div>
          ))}
        </div>

        {/* ── Table card ── */}
        <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
          {/* Card header */}
          <div className="flex items-center gap-3 px-5 py-3.5 flex-wrap" style={{ borderBottom: '1px solid #f1f5f9' }}>
            <div className="flex items-center gap-2">
              <ShieldAlert size={15} className="text-text-muted" />
              <span className="text-sm font-semibold text-text-primary">Incident Cases</span>
              <span className="text-xs text-text-muted">· {filtered.length} shown</span>
            </div>

            <div className="flex-1" />

            {/* Search */}
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              <input
                className="input pl-7 text-xs py-1.5 w-40"
                placeholder="Search user / case…"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>

            {/* Filter pills */}
            <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: '#f1f5f9' }}>
              {['ALL', 'OPEN', 'INVESTIGATING', 'CLOSED'].map(f => (
                <button key={f} onClick={() => setFilter(f)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                    filter === f ? 'bg-white text-text-primary shadow-sm' : 'text-text-muted hover:text-text-primary'
                  }`}>
                  {f === 'ALL' ? 'All' : f[0] + f.slice(1).toLowerCase()}
                  {counts[f] > 0 && <span className="ml-1 opacity-60">{counts[f]}</span>}
                </button>
              ))}
            </div>

            <button onClick={fetchIncidents}
              className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-800 transition-colors">
              <RefreshCw size={13} />
            </button>
          </div>

          {/* Table */}
          {loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 shimmer rounded-xl" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: '#f1f5f9' }}>
                <FolderOpen size={22} className="text-text-muted" />
              </div>
              <p className="font-semibold text-text-primary text-sm">No incidents found</p>
              <p className="text-xs text-text-muted">
                {filter !== 'ALL' ? `No ${filter.toLowerCase()} cases.` : 'No incident cases yet.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr style={{ borderBottom: '1px solid #f1f5f9', background: '#fafafa' }}>
                    {['Case #', 'User', 'Severity', 'Status', 'Risk Score', 'Assigned', 'Created', ''].map(h => (
                      <th key={h} className={`px-5 py-3 text-left text-[11px] font-bold text-text-muted uppercase tracking-wider ${
                        h === 'Risk Score' ? 'hidden md:table-cell' :
                        h === 'Assigned'   ? 'hidden lg:table-cell' :
                        h === 'Created'    ? 'hidden sm:table-cell' : ''
                      }`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((inc, idx) => {
                    const band = (inc.severity || 'LOW').toUpperCase()
                    const b    = BAND[band] || BAND.LOW
                    const st   = STATUS_STYLE[inc.status?.toUpperCase()] || STATUS_STYLE.OPEN

                    return (
                      <tr
                        key={inc.id}
                        onClick={() => navigate(`/incidents/${inc.id}`)}
                        className="cursor-pointer transition-colors hover:bg-bg-800 group"
                        style={idx < filtered.length - 1 ? { borderBottom: '1px solid #f1f5f9' } : {}}
                      >
                        {/* Case # */}
                        <td className="px-5 py-3.5">
                          <span className="font-mono text-xs font-bold px-2 py-1 rounded-lg"
                            style={{ background: '#f1f5f9', color: '#0f172a' }}>
                            {inc.case_number}
                          </span>
                        </td>

                        {/* User */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                              style={{ background: b.color }}>
                              {(inc.user_id || '?')[0]?.toUpperCase()}
                            </div>
                            <span className="text-sm font-semibold text-text-primary">{inc.user_id}</span>
                          </div>
                        </td>

                        {/* Severity */}
                        <td className="px-5 py-3.5">
                          <RiskBadge band={inc.severity} />
                        </td>

                        {/* Status */}
                        <td className="px-5 py-3.5">
                          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                            style={{ background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                            {inc.status}
                          </span>
                        </td>

                        {/* Risk Score */}
                        <td className="px-5 py-3.5 hidden md:table-cell">
                          <div className="flex items-center gap-1.5">
                            <div className="w-16 h-1.5 bg-bg-700 rounded-full overflow-hidden">
                              <div className="h-full rounded-full transition-all"
                                style={{ width: `${inc.risk_score || 0}%`, background: b.color }} />
                            </div>
                            <span className="font-mono text-xs font-bold text-text-primary">
                              {inc.risk_score?.toFixed(0) ?? '—'}
                            </span>
                          </div>
                        </td>

                        {/* Assigned */}
                        <td className="px-5 py-3.5 hidden lg:table-cell">
                          <span className="text-xs text-text-muted">{inc.assigned_to || '—'}</span>
                        </td>

                        {/* Created */}
                        <td className="px-5 py-3.5 hidden sm:table-cell">
                          <span className="text-xs text-text-muted">{formatDate(inc.created_at)}</span>
                        </td>

                        {/* Arrow */}
                        <td className="px-4 py-3.5">
                          <ChevronRight size={14} className="text-text-muted group-hover:text-text-primary transition-colors" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}
