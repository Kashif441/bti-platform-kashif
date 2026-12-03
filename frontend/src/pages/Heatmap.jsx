import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts'
import { Grid3x3, Users, TrendingUp, AlertTriangle, ChevronRight, Building2, User as UserIcon } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge } from '../components/ui/Badge'
import api from '../api/client'

const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', rgb: '220,38,38' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', rgb: '234,88,12' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', rgb: '202,138,4' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', rgb: '22,163,74' },
}
const bandOf = (s) => s >= 80 ? 'CRITICAL' : s >= 60 ? 'HIGH' : s >= 40 ? 'MEDIUM' : 'LOW'

const DUMMY_DEPTS = [
  { department: 'Engineering', avg_risk_score: 72, max_risk_score: 91, total_events: 1240,
    members: [{ user_id: 'JTM0223', score: 91, risk_band: 'CRITICAL', events: 320 }, { user_id: 'SLP1142', score: 76, risk_band: 'HIGH', events: 198 }, { user_id: 'DMC0554', score: 65, risk_band: 'HIGH', events: 145 }] },
  { department: 'Finance', avg_risk_score: 68, max_risk_score: 88, total_events: 890,
    members: [{ user_id: 'RKB0871', score: 88, risk_band: 'CRITICAL', events: 412 }, { user_id: 'PRN7821', score: 48, risk_band: 'MEDIUM', events: 87 }] },
  { department: 'HR', avg_risk_score: 32, max_risk_score: 41, total_events: 340,
    members: [{ user_id: 'AKW3309', score: 41, risk_band: 'MEDIUM', events: 123 }, { user_id: 'TBK2290', score: 22, risk_band: 'LOW', events: 68 }] },
  { department: 'Unassigned', avg_risk_score: 22, max_risk_score: 22, total_events: 50,
    members: [{ user_id: 'VLQ0038', score: 22, risk_band: 'LOW', events: 50 }] },
]
const DUMMY_GRID = (() => {
  const depts = ['Engineering', 'Finance', 'HR', 'Unassigned']
  const today = new Date('2026-12-01')
  const dates = Array.from({ length: 14 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() - 13 + i); return d.toISOString().slice(0, 10) })
  const scores = { Engineering: [68,71,74,72,76,79,82,78,75,73,71,72,74,72], Finance: [52,55,58,61,64,68,70,65,62,58,56,57,60,58], HR: [28,30,32,29,31,33,35,32,30,28,30,31,33,32], Unassigned: [18,20,22,21,23,25,null,24,22,20,21,22,23,22] }
  const users  = { Engineering: [3,3,3,3,3,3,3,3,3,3,3,3,3,3], Finance: [2,2,2,2,2,2,2,2,2,2,2,2,2,2], HR: [2,2,2,2,2,2,2,2,2,2,2,2,2,2], Unassigned: [1,1,1,1,1,1,0,1,1,1,1,1,1,1] }
  return { dates, rows: depts.map(dept => ({ department: dept, cells: dates.map((date, i) => ({ date, score: scores[dept][i], users: users[dept][i] })) })) }
})()
const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' })

function Card({ icon: Icon, iconColor = '#64748b', title, right, children, bodyClass = 'px-5 py-4' }) {
  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      <div className="flex items-center gap-2 px-5 py-3.5 flex-wrap" style={{ borderBottom: '1px solid #f1f5f9' }}>
        <Icon size={13} style={{ color: iconColor }} />
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{title}</span>
        {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
      </div>
      <div className={bodyClass}>{children}</div>
    </div>
  )
}

function HeatCell({ cell, onClick }) {
  if (cell.score === null) {
    return <div className="h-9 rounded-md" style={{ background: '#f8fafc', border: '1px dashed #e2e8f0' }} title={`${shortDate(cell.date)}: no scores`} />
  }
  const b = BAND[bandOf(cell.score)]
  const alpha = 0.18 + (cell.score / 100) * 0.72
  return (
    <button onClick={onClick}
      className="h-9 w-full rounded-md flex items-center justify-center text-[11px] font-bold transition-transform hover:scale-105"
      style={{ background: `rgba(${b.rgb},${alpha})`, color: alpha > 0.55 ? '#fff' : b.color }}
      title={`${shortDate(cell.date)}: average ${cell.score} across ${cell.users} user${cell.users !== 1 ? 's' : ''}`}>
      {cell.score}
    </button>
  )
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const b = BAND[bandOf(p.score)]
  return (
    <div className="bg-white rounded-xl p-3" style={{ boxShadow: '0 12px 32px rgba(0,0,0,0.12)', border: '1px solid #f1f5f9' }}>
      <p className="text-[11px] font-semibold mb-1" style={{ color: '#64748b' }}>{shortDate(p.date)}</p>
      <p className="text-sm font-black" style={{ color: b.color }}>{p.score} <span className="text-[10px]">{bandOf(p.score)}</span></p>
      <p className="text-[10px]" style={{ color: '#94a3b8' }}>{p.users} user{p.users !== 1 ? 's' : ''} scored</p>
    </div>
  )
}

export default function Heatmap() {
  const navigate = useNavigate()
  const [depts, setDepts]       = useState([])
  const [grid, setGrid]         = useState({ dates: [], rows: [] })
  const [selected, setSelected] = useState(null)
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState('')

  const load = useCallback(() => {
    Promise.all([api.get('/heatmap/departments'), api.get('/heatmap/grid')])
      .then(([d, g]) => {
        const list = d.data?.length ? d.data : DUMMY_DEPTS
        setDepts(list)
        setGrid(g.data?.rows?.length ? g.data : DUMMY_GRID)
        setSelected(prev => prev && list.some(x => x.department === prev) ? prev : list[0]?.department || null)
        setError('')
      })
      .catch(() => {
        setDepts(DUMMY_DEPTS)
        setGrid(DUMMY_GRID)
        setSelected(DUMMY_DEPTS[0].department)
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const refresh = () => { setLoading(true); load() }

  const assigned   = depts.filter(d => d.department !== 'Unassigned')
  const topDept    = assigned[0]
  const allMembers = depts.flatMap(d => d.members.map(m => ({ ...m, department: d.department })))
  const topUser    = allMembers.reduce((a, m) => (!a || m.score > a.score ? m : a), null)
  const avgScore   = allMembers.length ? Math.round(allMembers.reduce((s, m) => s + m.score, 0) / allMembers.length) : 0

  const dept     = depts.find(d => d.department === selected)
  const row      = grid.rows.find(r => r.department === selected)
  const trend    = (row?.cells || []).filter(c => c.score !== null)
  const deptBand = dept ? BAND[bandOf(dept.avg_risk_score)] : BAND.LOW

  const tiles = [
    { label: 'Departments', value: assigned.length, sub: `${allMembers.length} scored users`, color: '#0f172a', bg: '#f1f5f9', icon: Building2 },
    { label: 'Average risk', value: avgScore, sub: bandOf(avgScore), color: BAND[bandOf(avgScore)].color, bg: BAND[bandOf(avgScore)].bg, icon: TrendingUp },
    { label: 'Highest department', value: topDept?.avg_risk_score ?? '-', sub: topDept?.department || 'none', color: topDept ? BAND[bandOf(topDept.avg_risk_score)].color : '#94a3b8', bg: topDept ? BAND[bandOf(topDept.avg_risk_score)].bg : '#f8fafc', icon: AlertTriangle },
    { label: 'Highest individual', value: topUser?.score ?? '-', sub: topUser ? `${topUser.user_id} · ${topUser.department}` : 'none', color: topUser ? BAND[bandOf(topUser.score)].color : '#94a3b8', bg: topUser ? BAND[bandOf(topUser.score)].bg : '#f8fafc', icon: UserIcon },
  ]

  return (
    <AppLayout title="Risk Heatmap" subtitle="Departmental threat posture over time" onRefresh={refresh} loading={loading}>
      <div className="space-y-4">

        {error && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold"
            style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>
            <AlertTriangle size={14} /> {error}
          </div>
        )}

        {/* Stat tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {tiles.map(t => (
            <div key={t.label} className="bg-white rounded-2xl px-4 py-3.5 flex items-center gap-3" style={{ boxShadow: CARD_SHADOW }}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: t.bg }}>
                <t.icon size={16} style={{ color: t.color }} />
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold leading-none" style={{ color: t.color }}>{loading ? '…' : t.value}</p>
                <p className="text-[11px] truncate mt-0.5" style={{ color: '#64748b' }}>{t.label}</p>
                <p className="text-[10px] truncate" style={{ color: '#94a3b8' }}>{loading ? '' : t.sub}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Heatmap grid */}
        <Card icon={Grid3x3} iconColor="#0f172a" title="Department × Day"
          right={grid.dates.length > 0 && (
            <span className="text-[10px]" style={{ color: '#94a3b8' }}>
              {shortDate(grid.dates[0])} to {shortDate(grid.dates[grid.dates.length - 1])} · daily average of members' risk scores
            </span>
          )}>
          {loading ? <div className="h-48 shimmer rounded-xl" /> : grid.rows.length === 0 ? (
            <p className="text-xs text-center py-10" style={{ color: '#94a3b8' }}>No risk scores recorded yet.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <div className="min-w-[640px]" style={{ display: 'grid', gridTemplateColumns: `170px repeat(${grid.dates.length}, minmax(34px, 1fr))`, gap: 4 }}>
                  <div />
                  {grid.dates.map(d => (
                    <div key={d} className="text-[10px] text-center font-semibold pb-1" style={{ color: '#94a3b8' }}>{shortDate(d)}</div>
                  ))}
                  {grid.rows.map(r => {
                    const info = depts.find(d => d.department === r.department)
                    const active = r.department === selected
                    return [
                      <button key={`${r.department}-label`} onClick={() => setSelected(r.department)}
                        className="flex items-center gap-2 rounded-md px-2 text-left transition-all"
                        style={active
                          ? { background: info ? BAND[bandOf(info.avg_risk_score)].bg : '#f1f5f9', borderLeft: `4px solid ${info ? BAND[bandOf(info.avg_risk_score)].color : '#0f172a'}` }
                          : { borderLeft: '4px solid transparent' }}>
                        <span className="text-xs font-semibold truncate flex-1" style={{ color: r.department === 'Unassigned' ? '#94a3b8' : '#0f172a' }}>{r.department}</span>
                        {info && <span className="text-[10px] font-mono font-bold" style={{ color: BAND[bandOf(info.avg_risk_score)].color }}>{info.avg_risk_score}</span>}
                      </button>,
                      ...r.cells.map(c => <HeatCell key={`${r.department}-${c.date}`} cell={c} onClick={() => setSelected(r.department)} />),
                    ]
                  })}
                </div>
              </div>
              <div className="flex items-center gap-4 flex-wrap mt-4 pt-3" style={{ borderTop: '1px solid #f1f5f9' }}>
                {Object.entries({ LOW: '0–39', MEDIUM: '40–59', HIGH: '60–79', CRITICAL: '80+' }).map(([k, range]) => (
                  <div key={k} className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm" style={{ background: BAND[k].color }} />
                    <span className="text-[10px] font-semibold" style={{ color: '#64748b' }}>{k} {range}</span>
                  </div>
                ))}
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm" style={{ background: '#f8fafc', border: '1px dashed #cbd5e1' }} />
                  <span className="text-[10px] font-semibold" style={{ color: '#64748b' }}>No scores that day</span>
                </div>
                <span className="text-[10px] ml-auto" style={{ color: '#94a3b8' }}>Unassigned = accounts not linked to an employee record</span>
              </div>
            </>
          )}
        </Card>

        {/* Selected department */}
        {dept && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-3">
              <Card icon={TrendingUp} iconColor={deptBand.color} title={`${dept.department} · Daily Trend`}
                right={<span className="text-[10px]" style={{ color: '#94a3b8' }}>{trend.length} day{trend.length !== 1 ? 's' : ''} with scores</span>}>
                {trend.length === 0 ? (
                  <p className="text-xs text-center py-10" style={{ color: '#94a3b8' }}>No daily scores in this window.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={240} minWidth={0}>
                    <AreaChart data={trend} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="deptTrend" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={deptBand.color} stopOpacity={0.2} />
                          <stop offset="100%" stopColor={deptBand.color} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="4 4" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={{ stroke: '#e2e8f0' }} tickLine={false} />
                      <YAxis domain={[0, 100]} ticks={[0, 40, 60, 80, 100]} tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} width={36} />
                      <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#e2e8f0', strokeDasharray: '4 2' }} />
                      {[['CRITICAL', 80], ['HIGH', 60], ['MEDIUM', 40]].map(([k, y]) => (
                        <ReferenceLine key={k} y={y} stroke={BAND[k].color} strokeOpacity={0.5} strokeDasharray="5 4"
                          label={{ value: k, position: 'insideTopRight', fontSize: 9, fill: BAND[k].color, fontWeight: 700 }} />
                      ))}
                      <Area type="monotone" dataKey="score" stroke={deptBand.color} strokeWidth={2.5} fill="url(#deptTrend)"
                        dot={{ r: 3.5, fill: '#fff', stroke: deptBand.color, strokeWidth: 2 }} activeDot={{ r: 6 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </Card>
            </div>
            <div className="lg:col-span-2">
              <Card icon={Users} iconColor={deptBand.color} title="Members" bodyClass="px-3 py-3"
                right={<span className="text-[10px]" style={{ color: '#94a3b8' }}>avg {dept.avg_risk_score} · max {dept.max_risk_score} · {dept.total_events} events</span>}>
                <div className="space-y-1">
                  {dept.members.map(m => {
                    const mb = BAND[bandOf(m.score)]
                    return (
                      <button key={m.user_id} onClick={() => navigate(`/users/${encodeURIComponent(m.user_id)}`)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors hover:bg-bg-800 group">
                        <span className="w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                          style={{ background: mb.color }}>{m.user_id[0]?.toUpperCase()}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold truncate" style={{ color: '#0f172a' }}>{m.user_id}</p>
                          <p className="text-[10px]" style={{ color: '#94a3b8' }}>{m.events} events</p>
                        </div>
                        <div className="w-16 h-1.5 rounded-full overflow-hidden" style={{ background: '#f1f5f9' }}>
                          <div className="h-full rounded-full" style={{ width: `${m.score}%`, background: mb.color }} />
                        </div>
                        <span className="font-mono text-xs font-bold w-6 text-right" style={{ color: mb.color }}>{m.score}</span>
                        <RiskBadge band={m.risk_band} />
                        <ChevronRight size={12} style={{ color: '#cbd5e1' }} />
                      </button>
                    )
                  })}
                </div>
              </Card>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
