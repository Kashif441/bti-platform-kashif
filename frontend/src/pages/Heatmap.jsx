import { useState, useEffect } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts'
import { TrendingUp, Users, Activity, ChevronRight, AlertTriangle } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { scoreColor } from '../utils/format'
import api from '../api/client'

const BAND_META = {
  CRITICAL: { bg: '#fef2f2', border: '#fecaca', text: '#dc2626', dot: '#dc2626' },
  HIGH:     { bg: '#fff7ed', border: '#fed7aa', text: '#ea580c', dot: '#ea580c' },
  MEDIUM:   { bg: '#fefce8', border: '#fde047', text: '#ca8a04', dot: '#ca8a04' },
  LOW:      { bg: '#f0fdf4', border: '#bbf7d0', text: '#16a34a', dot: '#16a34a' },
}

function getBand(score) {
  if (score >= 75) return 'CRITICAL'
  if (score >= 60) return 'HIGH'
  if (score >= 40) return 'MEDIUM'
  return 'LOW'
}

function RiskPill({ band }) {
  const m = BAND_META[band] || BAND_META.LOW
  return (
    <span style={{
      fontSize: 9, fontWeight: 700, letterSpacing: '.06em',
      color: m.text, background: m.bg, border: `1px solid ${m.border}`,
      borderRadius: 99, padding: '2px 7px'
    }}>{band}</span>
  )
}

function DeptCard({ dept, selected, onClick }) {
  const score = dept.avg_risk_score ?? dept.display_score ?? 0
  const color = scoreColor(score)
  const band  = dept.risk_band || getBand(score)
  const isSelected = selected?.department === dept.department

  return (
    <button
      onClick={onClick}
      style={{
        background: isSelected ? '#f5f3ff' : '#fff',
        border: `1.5px solid ${isSelected ? '#8b5cf6' : '#ebebeb'}`,
        borderRadius: 14,
        padding: '16px',
        textAlign: 'left',
        width: '100%',
        cursor: 'pointer',
        transition: 'all .18s',
        boxShadow: isSelected ? '0 0 0 3px #8b5cf620' : '0 1px 3px rgba(0,0,0,.04)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <p style={{ fontSize: 13, fontWeight: 600, color: '#111', marginBottom: 4, lineHeight: 1.3 }}>
            {dept.department}
          </p>
          <RiskPill band={band} />
        </div>
        <div style={{ textAlign: 'right' }}>
          <p style={{ fontSize: 22, fontWeight: 800, color, lineHeight: 1, fontFamily: 'monospace' }}>{score}</p>
          <p style={{ fontSize: 10, color: '#bbb', marginTop: 2 }}>/ 100</p>
        </div>
      </div>

      {/* Progress bar */}
      <div style={{ width: '100%', height: 6, background: '#f0f0f0', borderRadius: 99, overflow: 'hidden', marginBottom: 10 }}>
        <div style={{
          height: '100%', borderRadius: 99,
          width: `${score}%`,
          background: `linear-gradient(90deg, ${color}88, ${color})`,
          transition: 'width .4s ease',
        }} />
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <Users size={11} style={{ color: '#bbb' }} />
          <span style={{ fontSize: 11, color: '#999' }}>{dept.user_count || 0} users</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <Activity size={11} style={{ color: '#bbb' }} />
          <span style={{ fontSize: 11, color: '#999' }}>{dept.total_events || 0} events</span>
        </div>
        <ChevronRight size={13} style={{ color: isSelected ? '#8b5cf6' : '#ccc' }} />
      </div>
    </button>
  )
}

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const val = payload[0]?.value
  const band = getBand(val)
  const m = BAND_META[band]
  return (
    <div style={{
      background: '#fff', border: '1px solid #ebebeb', borderRadius: 10,
      padding: '10px 14px', boxShadow: '0 8px 24px rgba(0,0,0,.10)', minWidth: 150,
    }}>
      <p style={{ fontSize: 11, fontWeight: 600, color: '#999', marginBottom: 8 }}>{label}</p>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 11, color: '#666' }}>Avg Risk Score</span>
        <span style={{ fontSize: 14, fontWeight: 800, color: m.text, fontFamily: 'monospace' }}>{val}</span>
      </div>
      <div style={{ marginTop: 6 }}>
        <RiskPill band={band} />
      </div>
    </div>
  )
}

export default function Heatmap() {
  const [depts, setDepts] = useState([])
  const [selected, setSelected] = useState(null)
  const [trend, setTrend] = useState([])
  const [trendLoading, setTrendLoading] = useState(false)
  const [loading, setLoading] = useState(true)

  const fetchDepts = () => {
    setLoading(true)
    api.get('/heatmap/departments')
      .then(r => setDepts(Array.isArray(r.data) ? r.data : Object.entries(r.data).map(([k, v]) => ({ department: k, ...v }))))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchDepts() }, [])

  const selectDept = (dept) => {
    setSelected(dept)
    setTrendLoading(true)
    api.get(`/heatmap/departments/${dept.department}/trend`)
      .then(r => setTrend(Array.isArray(r.data) ? r.data : []))
      .catch(() => setTrend([]))
      .finally(() => setTrendLoading(false))
  }

  const topRisk = [...depts].sort((a, b) => (b.avg_risk_score ?? 0) - (a.avg_risk_score ?? 0))[0]
  const avgScore = depts.length ? Math.round(depts.reduce((s, d) => s + (d.avg_risk_score ?? 0), 0) / depts.length) : 0
  const criticalCount = depts.filter(d => getBand(d.avg_risk_score ?? 0) === 'CRITICAL').length

  const trendColor = selected ? scoreColor(selected.avg_risk_score ?? 0) : '#4f46e5'

  return (
    <AppLayout title="Risk Heatmap" subtitle="Departmental threat posture" onRefresh={fetchDepts} loading={loading}>

      {/* Summary bar */}
      {!loading && depts.length > 0 && (
        <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
          {[
            { label: 'Departments', value: depts.length, icon: <Activity size={14} />, color: '#4f46e5' },
            { label: 'Avg Risk Score', value: avgScore, icon: <TrendingUp size={14} />, color: scoreColor(avgScore) },
            { label: 'Critical Depts', value: criticalCount, icon: <AlertTriangle size={14} />, color: '#dc2626' },
            { label: 'Highest Risk', value: topRisk?.department || '—', icon: <Users size={14} />, color: '#ea580c', small: true },
          ].map(s => (
            <div key={s.label} style={{
              background: '#fff', border: '1px solid #ebebeb', borderRadius: 12,
              padding: '12px 16px', flex: '1 1 160px', minWidth: 0,
              boxShadow: '0 1px 3px rgba(0,0,0,.04)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color: s.color }}>
                {s.icon}
                <span style={{ fontSize: 10, fontWeight: 600, color: '#aaa', textTransform: 'uppercase', letterSpacing: '.06em' }}>{s.label}</span>
              </div>
              <p style={{ fontSize: s.small ? 14 : 22, fontWeight: 800, color: s.color, fontFamily: s.small ? 'Inter' : 'monospace', lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {s.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Department grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        {loading
          ? Array.from({ length: 8 }).map((_, i) => <div key={i} className="card h-32 shimmer" />)
          : depts.map((d, i) => (
            <DeptCard key={i} dept={d} selected={selected} onClick={() => selectDept(d)} />
          ))
        }
      </div>

      {/* Trend chart */}
      {selected && (
        <div className="card p-5 animate-slide-in">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: '#111', marginBottom: 4 }}>
                {selected.department} — 7-Day Risk Trend
              </h3>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <RiskPill band={selected.risk_band || getBand(selected.avg_risk_score ?? 0)} />
                <span style={{ fontSize: 11, color: '#aaa' }}>{selected.user_count} users · {selected.total_events} events</span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <p style={{ fontSize: 28, fontWeight: 800, color: trendColor, lineHeight: 1, fontFamily: 'monospace' }}>
                {selected.avg_risk_score}
              </p>
              <p style={{ fontSize: 10, color: '#bbb' }}>current score</p>
            </div>
          </div>

          {trendLoading ? (
            <div className="h-48 shimmer rounded-lg" />
          ) : trend.length === 0 ? (
            <div className="flex items-center justify-center h-48 text-text-muted text-sm">No trend data</div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={trend} margin={{ top: 10, right: 16, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor={trendColor} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={trendColor} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 4" stroke="#f3f3f3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#bbb', fontSize: 11 }} axisLine={{ stroke: '#ebebeb' }} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#bbb', fontSize: 11 }} axisLine={false} tickLine={false} width={32} />
                  <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#e0e0e0', strokeWidth: 1.5, strokeDasharray: '4 2' }} />
                  <ReferenceLine y={75} stroke="#f59e0b" strokeDasharray="5 3" strokeWidth={1.5}
                    label={{ value: 'Alert 75', position: 'insideTopRight', fontSize: 10, fill: '#f59e0b', fontWeight: 600, dy: -6 }} />
                  <ReferenceLine y={60} stroke="#ea580c" strokeDasharray="3 3" strokeWidth={1}
                    label={{ value: 'High 60', position: 'insideTopRight', fontSize: 10, fill: '#ea580c', fontWeight: 600, dy: -6 }} />
                  <Area
                    type="monotone" dataKey="avg_risk_score" name="Risk Score"
                    stroke={trendColor} strokeWidth={2.5}
                    fill="url(#trendGrad)"
                    dot={{ r: 4, fill: '#fff', stroke: trendColor, strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#fff', stroke: trendColor, strokeWidth: 2.5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>

              {/* Mini legend */}
              <div style={{ display: 'flex', gap: 16, marginTop: 10, paddingTop: 10, borderTop: '1px solid #f3f3f3', flexWrap: 'wrap' }}>
                {[
                  { color: trendColor,  label: 'Avg Risk Score', dashed: false },
                  { color: '#f59e0b',   label: 'Alert Threshold (75)',  dashed: true },
                  { color: '#ea580c',   label: 'High Risk (60)', dashed: true },
                ].map(item => (
                  <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <svg width="20" height="10">
                      <line x1="0" y1="5" x2="20" y2="5" stroke={item.color} strokeWidth="2"
                        strokeDasharray={item.dashed ? '4 2' : undefined} strokeLinecap="round" />
                    </svg>
                    <span style={{ fontSize: 11, color: '#666', fontWeight: 500 }}>{item.label}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {!selected && !loading && depts.length > 0 && (
        <div className="card p-8 text-center">
          <TrendingUp size={24} className="text-text-muted mx-auto mb-3" />
          <p className="text-sm font-medium text-text-primary mb-1">Select a department</p>
          <p className="text-sm text-text-muted">Click any department card above to view its 7-day risk trend.</p>
        </div>
      )}
    </AppLayout>
  )
}
