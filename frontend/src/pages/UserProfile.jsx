import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Search, Users, ChevronRight, Wifi, WifiOff, Globe, Shield, Mail, Brain,
  Activity, BarChart3, FolderOpen, Bell, CheckCircle, XCircle, Target, Gavel,
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import RiskGauge from '../components/charts/RiskGauge'
import RiskHistoryChart from '../components/charts/RiskHistoryChart'
import BaselineChart from '../components/charts/BaselineChart'
import SHAPChart from '../components/charts/SHAPChart'
import { RiskBadge } from '../components/ui/Badge'
import api from '../api/client'
import { formatDate } from '../utils/format'
import { getUser } from '../utils/auth'

const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}
const bandOf = (s) => s >= 80 ? 'CRITICAL' : s >= 60 ? 'HIGH' : s >= 40 ? 'MEDIUM' : 'LOW'

// Must match the ML feature pipeline (user_explainer.py): 09:00–18:00, hour as recorded by the agent.
const WORK_START = 9
const WORK_END   = 18
const parseTs  = (iso) => iso ? new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`) : null
const isAfterHours = (d) => !!d && (d.getUTCHours() < WORK_START || d.getUTCHours() >= WORK_END)
const fmtTime  = (d) => d ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '—'
const fmtDay   = (d) => d ? d.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''

const SIGNAL_INFO = [
  { key: 'signal_a', label: 'ML anomaly',         weight: 'alpha' },
  { key: 'signal_b', label: 'Baseline deviation', weight: 'beta' },
  { key: 'signal_c', label: 'Context',            weight: 'gamma' },
  { key: 'signal_d', label: 'Asset tier',         weight: 'delta' },
]

function Card({ icon: Icon, iconColor = '#64748b', title, right, children, bodyClass = 'px-5 py-4' }) {
  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      <div className="flex items-center gap-2 px-5 py-3.5" style={{ borderBottom: '1px solid #f1f5f9' }}>
        <Icon size={13} style={{ color: iconColor }} />
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: '#64748b' }}>{title}</span>
        {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
      </div>
      <div className={bodyClass}>{children}</div>
    </div>
  )
}

function Empty({ children }) {
  return <p className="text-xs text-center py-8" style={{ color: '#94a3b8' }}>{children}</p>
}

function StatTile({ label, value, color = '#0f172a' }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
      <p className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: '#94a3b8' }}>{label}</p>
      <p className="text-xl font-extrabold leading-none" style={{ color }}>{value}</p>
    </div>
  )
}

/* ── AI summary ─────────────────────────────────────────────────────────── */
function AISummary({ explain, band }) {
  const raw = explain?.executive_summary || ''
  const b   = BAND[band] || BAND.LOW
  const items   = (text) => [...(text || '').matchAll(/^\d+\.\s*([^\n]+)/gm)].map(x => x[1].trim())
  const section = (header) => raw.match(new RegExp(`${header}[^:\\n]*:\\n([\\s\\S]*?)(?:\\n\\n|$)`))?.[1]
  const hasSections = /TOP RISK|PROTECTIVE FACTORS/.test(raw)
  const groups = [
    { title: 'Risk drivers',       list: hasSections ? items(section('TOP RISK')) : items(raw), color: b.color, bg: b.bg, border: b.border },
    { title: 'Protective factors', list: hasSections ? items(section('PROTECTIVE FACTORS')) : [], color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  ].filter(g => g.list.length)
  const context = raw.split('\n').find(l => l.trim() && !/^(THREAT SCORE:|TOP RISK|PROTECTIVE FACTORS|RECOMMENDED ACTION:|\d+\.)/.test(l))
  const action  = raw.match(/RECOMMENDED ACTION:\s*(.+)/)?.[1]?.trim()

  return (
    <div className="space-y-4">
      {context && <p className="text-xs leading-relaxed" style={{ color: '#475569' }}>{context.trim()}</p>}
      {groups.map(g => (
        <div key={g.title}>
          <p className="text-[10px] font-bold uppercase tracking-wider mb-2" style={{ color: '#94a3b8' }}>{g.title}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {g.list.map((ind, i) => {
              const idx = ind.indexOf(':')
              return (
                <div key={i} className="flex gap-2.5 rounded-xl px-3 py-2.5" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
                  <span className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-extrabold shrink-0"
                    style={{ background: g.bg, color: g.color, border: `1px solid ${g.border}` }}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold" style={{ color: '#0f172a' }}>{idx > -1 ? ind.slice(0, idx) : ind}</p>
                    {idx > -1 && <p className="text-[11px] leading-snug mt-0.5" style={{ color: '#64748b' }}>{ind.slice(idx + 1).trim()}</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {action && (
        <div className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: b.bg, border: `1px solid ${b.border}` }}>
          <Target size={13} style={{ color: b.color }} />
          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: b.color }}>Recommended action</span>
          <span className="text-xs" style={{ color: '#334155' }}>{action}</span>
        </div>
      )}
    </div>
  )
}

/* ── VPN ────────────────────────────────────────────────────────────────── */
function VpnPanel({ userId }) {
  const [events, setEvents]   = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!userId) return
    api.get(`/connectors/vpn/activity/${userId}`)
      .then(r => setEvents(r.data || []))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false))
  }, [userId])

  const connects    = events.filter(e => e.action === 'CONNECT')
  const afterHours  = connects.filter(e => isAfterHours(parseTs(e.timestamp)))
  const externalIPs = [...new Set(connects.filter(e => e.external).map(e => e.client_ip))]

  return (
    <Card icon={Shield} iconColor="#0891b2" title="VPN Activity"
      right={<span className="text-[11px]" style={{ color: '#94a3b8' }}>{events.length} events</span>}>
      {loading ? <div className="h-24 shimmer rounded-xl" /> : events.length === 0 ? (
        <Empty>No VPN activity recorded for this user.</Empty>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <StatTile label="Sessions" value={connects.length} />
            <StatTile label="After hours" value={afterHours.length} color={afterHours.length ? '#ea580c' : '#0f172a'} />
            <StatTile label="External IPs" value={externalIPs.length} color={externalIPs.length ? '#dc2626' : '#0f172a'} />
          </div>
          <div className="space-y-1.5">
            {events.slice(0, 8).map(ev => {
              const ts = parseTs(ev.timestamp)
              const connect = ev.action === 'CONNECT'
              const late = connect && isAfterHours(ts)
              return (
                <div key={ev.id} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[11px]" style={{ background: '#f8fafc' }}>
                  {connect ? <Wifi size={12} style={{ color: '#16a34a' }} /> : <WifiOff size={12} style={{ color: '#94a3b8' }} />}
                  <span className="font-semibold w-20 shrink-0" style={{ color: connect ? '#16a34a' : '#64748b' }}>{connect ? 'Connected' : 'Disconnected'}</span>
                  <span className="flex-1 truncate" style={{ color: '#475569' }}>{ev.gateway || 'VPN'}</span>
                  {ev.client_ip && (
                    <span className="flex items-center gap-1 font-mono" style={{ color: ev.external ? '#dc2626' : '#64748b' }}>
                      <Globe size={10} />{ev.client_ip}
                    </span>
                  )}
                  <span className="font-mono shrink-0" style={{ color: late ? '#ea580c' : '#94a3b8', fontWeight: late ? 700 : 400 }}>
                    {fmtDay(ts)} {fmtTime(ts)}
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </Card>
  )
}

/* ── Email ──────────────────────────────────────────────────────────────── */
function EmailPanel({ userId }) {
  const [events, setEvents]   = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!userId) return
    api.get(`/connectors/gmail/activity/${userId}`)
      .then(r => setEvents((r.data || []).filter(e => e.emails_sent > 0)))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false))
  }, [userId])

  const totalSent = events.reduce((s, e) => s + (e.emails_sent || 0), 0)
  const afterHrs  = events.reduce((s, e) => s + (e.emails_after_hours || 0), 0)
  const avgAtt    = events.length ? (events.reduce((s, e) => s + (e.avg_attachments || 0), 0) / events.length).toFixed(1) : '0'

  return (
    <Card icon={Mail} iconColor="#0891b2" title="Email Activity"
      right={<span className="text-[11px]" style={{ color: '#94a3b8' }}>{events.length} snapshots</span>}>
      {loading ? <div className="h-24 shimmer rounded-xl" /> : events.length === 0 ? (
        <Empty>No email activity recorded for this user.</Empty>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <StatTile label="Emails sent" value={totalSent} />
            <StatTile label="After hours" value={afterHrs} color={afterHrs ? '#ea580c' : '#0f172a'} />
            <StatTile label="Avg attachments" value={avgAtt} />
          </div>
          <div className="space-y-1.5">
            {events.slice(0, 8).map(ev => {
              const ts = parseTs(ev.timestamp)
              return (
                <div key={ev.id} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[11px]" style={{ background: '#f8fafc' }}>
                  <Mail size={12} style={{ color: '#475569' }} />
                  <span className="flex-1 font-semibold" style={{ color: '#334155' }}>
                    {ev.emails_sent} sent
                    {ev.emails_after_hours > 0 && <span className="ml-2" style={{ color: '#ea580c' }}>{ev.emails_after_hours} after hours</span>}
                    {ev.avg_attachments > 0 && <span className="ml-2 font-normal" style={{ color: '#94a3b8' }}>{ev.avg_attachments} avg attachments</span>}
                  </span>
                  <span className="font-mono" style={{ color: '#94a3b8' }}>{fmtDay(ts)} {fmtTime(ts)}</span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </Card>
  )
}

/* ── Page ───────────────────────────────────────────────────────────────── */
export default function UserProfile() {
  const { userId } = useParams()
  const navigate = useNavigate()
  const currentUser = getUser()

  const [search, setSearch]             = useState('')
  const [allUsers, setAllUsers]         = useState([])
  const [usersLoading, setUsersLoading] = useState(true)
  const [showUserList, setShowUserList] = useState(false)

  const [risk, setRisk]           = useState(null)
  const [history, setHistory]     = useState([])
  const [explain, setExplain]     = useState(null)
  const [baseline, setBaseline]   = useState(null)
  const [peers, setPeers]         = useState(null)
  const [incidents, setIncidents] = useState([])
  const [alerts, setAlerts]       = useState([])
  const [verdicts, setVerdicts]   = useState([])
  const [loadedFor, setLoadedFor] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [feedback, setFeedback]   = useState({ note: '', sending: false, error: '' })
  const latestUid = useRef(userId)
  useEffect(() => { latestUid.current = userId }, [userId])
  const loading = (!!userId && loadedFor !== userId) || refreshing

  useEffect(() => {
    if (currentUser?.role === 'employee') navigate('/storage', { replace: true })
  }, [currentUser?.role, navigate])

  const loadUser = useCallback((uid) => {
    if (!uid) return
    Promise.allSettled([
      api.get(`/risk/scores/${encodeURIComponent(uid)}/latest`),
      api.get(`/risk/scores/${encodeURIComponent(uid)}/history`),
      api.get(`/explain/user/${encodeURIComponent(uid)}`),
      api.get(`/baseline/${encodeURIComponent(uid)}`),
      api.get(`/baseline/${encodeURIComponent(uid)}/peer-comparison`),
      api.get('/incidents'),
      api.get('/alerts', { params: { user_id: uid, include_acknowledged: true, limit: 500 } }),
      api.get(`/anomaly/feedback/user/${encodeURIComponent(uid)}`),
    ]).then(([r, h, ex, bl, pc, inc, al, fb]) => {
      if (latestUid.current !== uid) return
      setRisk(r.value?.data || null)
      setHistory(h.value?.data || [])
      setExplain(ex.value?.data || null)
      setBaseline(bl.value?.data || null)
      setPeers(pc.value?.data || null)
      setIncidents((inc.value?.data || []).filter(i => i.user_id === uid))
      setAlerts((al.value?.data || []).filter(a => a.user_id === uid))
      setVerdicts(fb.value?.data || [])
      setLoadedFor(uid)
      setRefreshing(false)
    })
  }, [])

  const refresh = () => { setRefreshing(true); loadUser(userId) }

  useEffect(() => {
    api.get('/risk/scores/top?limit=200')
      .then(r => setAllUsers(r.data || []))
      .catch(() => setAllUsers([]))
      .finally(() => setUsersLoading(false))
  }, [])

  useEffect(() => { if (userId) loadUser(userId) }, [userId, loadUser])

  const submitVerdict = (verdict) => {
    setFeedback(f => ({ ...f, sending: true, error: '' }))
    api.post('/anomaly/feedback', {
      user_id: userId,
      score_id: risk?.id || null,
      is_false_positive: verdict === 'false_positive',
      analyst_note: feedback.note,
    }).then(() => {
      setFeedback({ note: '', sending: false, error: '' })
      api.get(`/anomaly/feedback/user/${encodeURIComponent(userId)}`).then(r => setVerdicts(r.data || []))
    }).catch(() => setFeedback(f => ({ ...f, sending: false, error: 'Could not save the verdict. Please try again.' })))
  }

  const listUsers = (userId && !allUsers.some(u => u.user_id === userId))
    ? [{ user_id: userId, display_score: null, risk_band: null }, ...allUsers]
    : allUsers
  const filteredUsers = search.trim()
    ? listUsers.filter(u => u.user_id?.toLowerCase().includes(search.toLowerCase()))
    : listUsers

  const score    = risk?.display_score ?? null
  const band     = score !== null ? bandOf(score) : null
  const b        = BAND[band] || { color: '#94a3b8', bg: '#f8fafc', border: '#e2e8f0' }
  const weights  = risk?.weights || {}
  const openCases = incidents.filter(i => !['RESOLVED', 'DISMISSED', 'CLOSED'].includes((i.status || '').toUpperCase()))
  const alertCounts = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(k => [k, alerts.filter(a => a.risk_band === k).length])

  const baselineData = Object.entries(baseline?.baseline_dimensions || {}).map(([k, v]) => ({
    dimension: k.replace(/_/g, ' '),
    baseline: Number(v.mean || 0),
    current: Number(v.current || 0),
  }))

  return (
    <AppLayout title="User Behavior Analytics" subtitle={userId ? `Threat profile for ${userId}` : 'Individual behavioral risk profiling'}
      onRefresh={userId ? refresh : undefined} loading={loading}>

      <button onClick={() => setShowUserList(v => !v)}
        className="md:hidden mb-3 w-full flex items-center justify-center gap-2 bg-white rounded-xl py-2 text-xs font-semibold"
        style={{ boxShadow: CARD_SHADOW, color: '#0f172a' }}>
        <Users size={14} /> {showUserList ? 'Hide user list' : `Show user list (${filteredUsers.length})`}
      </button>

      <div className="flex flex-col md:flex-row gap-4">

        {/* ── User list ── */}
        <div className={`${showUserList ? 'flex' : 'hidden'} md:flex w-full md:w-64 shrink-0 flex-col md:relative md:min-h-[calc(100vh-7rem)]`}>
          <div className="bg-white rounded-2xl overflow-hidden flex flex-col max-h-[28rem] md:max-h-none md:absolute md:inset-0" style={{ boxShadow: CARD_SHADOW }}>
            <div className="px-3 py-3" style={{ borderBottom: '1px solid #f1f5f9' }}>
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: '#94a3b8' }} />
                <input className="input pl-7 text-xs py-1.5 w-full" placeholder="Search users…" value={search} onChange={e => setSearch(e.target.value)} />
              </div>
              <p className="text-[10px] font-bold uppercase tracking-wider mt-2" style={{ color: '#94a3b8' }}>{filteredUsers.length} users · latest score</p>
            </div>
            <div className="overflow-y-auto flex-1 min-h-0">
              {usersLoading ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="mx-3 my-2 h-10 shimmer rounded-xl" />
              )) : filteredUsers.length === 0 ? <Empty>No users found</Empty> : filteredUsers.map(u => {
                const ub = u.display_score !== null ? BAND[bandOf(u.display_score)] : null
                const active = userId === u.user_id
                return (
                  <button key={u.user_id} onClick={() => { navigate(`/users/${encodeURIComponent(u.user_id)}`); setShowUserList(false) }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-bg-800"
                    style={{ background: active ? '#f1f5f9' : undefined, borderLeft: `3px solid ${active ? '#0f172a' : 'transparent'}` }}>
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                      style={{ background: ub?.color || '#cbd5e1' }}>{u.user_id?.[0]?.toUpperCase() || 'U'}</span>
                    <span className="flex-1 min-w-0 text-xs font-semibold truncate" style={{ color: '#0f172a' }}>{u.user_id}</span>
                    <span className="font-mono text-xs font-bold shrink-0" style={{ color: ub?.color || '#94a3b8' }}>
                      {u.display_score ?? 'n/a'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* ── Profile ── */}
        <div className="flex-1 min-w-0">
          {!userId ? (
            <div className="bg-white rounded-2xl py-20 flex flex-col items-center gap-3" style={{ boxShadow: CARD_SHADOW }}>
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: '#f1f5f9' }}>
                <Users size={20} style={{ color: '#94a3b8' }} />
              </div>
              <p className="text-sm font-semibold" style={{ color: '#0f172a' }}>Select a user</p>
              <p className="text-xs" style={{ color: '#94a3b8' }}>Pick anyone from the list to view their threat profile.</p>
            </div>
          ) : loading ? (
            <div className="space-y-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-40 shimmer rounded-2xl" />)}</div>
          ) : (
            <div className="space-y-4">

              {/* Header */}
              <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
                <div style={{ height: 4, background: b.color }} />
                <div className="px-5 py-4 flex items-center gap-4 flex-wrap">
                  <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-lg font-black text-white shrink-0" style={{ background: b.color }}>
                    {userId[0]?.toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold" style={{ color: '#0f172a' }}>{userId}</h2>
                      {band && <RiskBadge band={band} />}
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: '#64748b' }}>
                      {baseline?.department || peers?.department || 'Department unknown'}
                      {risk?.computed_at && <> · last scored {formatDate(risk.computed_at)}</>}
                    </p>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <button onClick={() => navigate('/incidents')}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
                      style={openCases.length ? { background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' } : { background: '#f8fafc', color: '#64748b', borderColor: '#e2e8f0' }}>
                      <FolderOpen size={12} /> {openCases.length} open case{openCases.length !== 1 ? 's' : ''}
                    </button>
                    <button onClick={() => navigate('/alerts')}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
                      style={{ background: '#f8fafc', color: '#0f172a', borderColor: '#e2e8f0' }}>
                      <Bell size={12} /> {alerts.length} alerts
                    </button>
                  </div>
                </div>
              </div>

              {/* Score + history */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <Card icon={Activity} iconColor={b.color} title="Current Risk">
                  {score === null ? (
                    <div className="py-8 text-center">
                      <p className="text-sm font-semibold" style={{ color: '#475569' }}>Not scored yet</p>
                      <p className="text-[11px] mt-1" style={{ color: '#94a3b8' }}>No risk score has been computed for this user.</p>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-center"><RiskGauge score={score} band={band} /></div>
                      <p className="text-[10px] text-center font-semibold mb-3" style={{ color: '#94a3b8' }}>Combined score from the latest scored day</p>
                      <div className="space-y-2">
                        {SIGNAL_INFO.map(s => {
                          const v = Number(risk?.[s.key] ?? 0)
                          return (
                            <div key={s.key}>
                              <div className="flex justify-between text-[11px] mb-0.5">
                                <span style={{ color: '#475569' }}>{s.label} <span style={{ color: '#94a3b8' }}>· {Math.round((weights[s.weight] || 0) * 100)}%</span></span>
                                <span className="font-mono font-bold" style={{ color: '#0f172a' }}>{v.toFixed(2)}</span>
                              </div>
                              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: '#f1f5f9' }}>
                                <div className="h-full rounded-full" style={{ width: `${v * 100}%`, background: b.color }} />
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </>
                  )}
                </Card>
                <div className="lg:col-span-2">
                  <Card icon={BarChart3} iconColor={b.color} title="Risk Score History"
                    right={<span className="text-[10px]" style={{ color: '#94a3b8' }}>same score as the gauge, one point per scoring run</span>}>
                    <RiskHistoryChart data={history} />
                  </Card>
                </div>
              </div>

              {/* Investigations */}
              <Card icon={FolderOpen} iconColor="#dc2626" title="Investigations">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider mb-2" style={{ color: '#94a3b8' }}>Incident cases</p>
                    {incidents.length === 0 ? <p className="text-xs py-3" style={{ color: '#94a3b8' }}>No incident cases for this user.</p> : (
                      <div className="space-y-1.5">
                        {incidents.map(i => {
                          const ib = BAND[(i.severity || 'LOW').toUpperCase()] || BAND.LOW
                          return (
                            <button key={i.id} onClick={() => navigate(`/incidents/${i.id}`)}
                              className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-bg-800 group"
                              style={{ background: '#f8fafc' }}>
                              <span className="font-mono text-[11px] font-bold" style={{ color: '#0f172a' }}>{i.case_number}</span>
                              <span className="text-[11px] font-bold" style={{ color: ib.color }}>{Math.round(i.risk_score || 0)}</span>
                              <span className="text-[10px]" style={{ color: '#94a3b8' }}>at detection</span>
                              <span className="ml-auto text-[10px] font-bold uppercase" style={{ color: '#64748b' }}>{i.status}</span>
                              <ChevronRight size={12} style={{ color: '#94a3b8' }} />
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider mb-2" style={{ color: '#94a3b8' }}>Alerts by severity</p>
                    <div className="grid grid-cols-4 gap-2">
                      {alertCounts.map(([k, n]) => (
                        <button key={k} onClick={() => navigate('/alerts')} className="rounded-xl py-2.5 text-center" style={{ background: BAND[k].bg }}>
                          <div className="text-lg font-extrabold leading-none" style={{ color: BAND[k].color }}>{n}</div>
                          <div className="text-[9px] font-bold uppercase tracking-wider mt-1" style={{ color: BAND[k].color }}>{k}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>

              {/* XAI */}
              <Card icon={Brain} iconColor={b.color} title="Why This Score?"
                right={explain && <span className="text-[10px] font-semibold" style={{ color: '#94a3b8' }}>SHAP · XGBoost model</span>}>
                {!explain ? (
                  <Empty>No explanation yet. One is generated once this user has a risk score and recorded activity.</Empty>
                ) : (
                  <div className="space-y-5">
                    <AISummary explain={explain} band={band || 'LOW'} />
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4" style={{ borderTop: '1px solid #f1f5f9' }}>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider mb-3" style={{ color: '#94a3b8' }}>Feature attribution</p>
                        {explain.top_features?.length ? <SHAPChart features={explain.top_features} /> : <Empty>No SHAP data.</Empty>}
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider mb-3" style={{ color: '#94a3b8' }}>MITRE ATT&CK mapping</p>
                        {explain.mitre_ttps?.length ? (
                          <div className="space-y-2">
                            {explain.mitre_ttps.map((t, i) => (
                              <div key={i} className="flex items-start gap-3 rounded-xl px-3 py-2.5" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
                                <span className="font-mono text-[10px] font-extrabold px-2 py-1 rounded-md shrink-0"
                                  style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>{t.technique_id}</span>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold" style={{ color: '#0f172a' }}>{t.technique_name}</p>
                                  <span className="text-[10px] font-semibold" style={{ color: '#64748b' }}>{t.tactic}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : <Empty>No MITRE techniques mapped.</Empty>}
                      </div>
                    </div>
                  </div>
                )}
              </Card>

              {/* Baseline + peers */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card icon={BarChart3} iconColor="#0f172a" title="Behavioral Baseline"
                  right={baseline?.days_of_data > 0 && (
                    <span className="text-[10px]" style={{ color: '#94a3b8' }}>
                      {baseline.days_of_data} day{baseline.days_of_data !== 1 ? 's' : ''} of history{baseline.cold_start ? ' · still learning' : ''}
                    </span>
                  )}>
                  {baselineData.length ? <BaselineChart data={baselineData} /> : <Empty>No baseline yet. It is built from this user's recorded activity.</Empty>}
                </Card>
                <Card icon={Users} iconColor="#0f172a" title="Peer Comparison"
                  right={peers?.department && <span className="text-[10px]" style={{ color: '#94a3b8' }}>{peers.department} · {peers.peer_count} peer{peers.peer_count !== 1 ? 's' : ''}</span>}>
                  {!peers?.comparisons?.length || peers.peer_count === 0 ? (
                    <Empty>{peers?.department ? 'No colleagues in this department have enough activity to compare against yet.' : 'Department unknown, so there is no peer group to compare against.'}</Empty>
                  ) : (
                    <div className="space-y-3">
                      {peers.comparisons.map(c => {
                        const r = c.ratio
                        const high = r !== null && r > 1.5
                        const low  = r !== null && r < 0.5
                        const color = high ? '#dc2626' : low ? '#16a34a' : '#0891b2'
                        return (
                          <div key={c.metric}>
                            <div className="flex items-center justify-between mb-1 text-[11px]">
                              <span style={{ color: '#475569' }}>{c.label}</span>
                              <span className="font-mono" style={{ color: '#64748b' }}>
                                {c.user_mean} vs {c.peer_mean}
                                <span className="ml-2 font-bold" style={{ color }}>{r === null ? 'n/a' : `${r}×`}</span>
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: '#f1f5f9' }}>
                              <div className="h-full rounded-full" style={{ width: `${r === null ? 0 : Math.min(r * 50, 100)}%`, background: color }} />
                            </div>
                          </div>
                        )
                      })}
                      <p className="text-[10px]" style={{ color: '#94a3b8' }}>Daily averages: this user vs. department colleagues. 1× means typical.</p>
                    </div>
                  )}
                </Card>
              </div>

              {/* Connectors */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <VpnPanel key={`vpn-${userId}`} userId={userId} />
                <EmailPanel key={`mail-${userId}`} userId={userId} />
              </div>
              <p className="text-[10px] -mt-2" style={{ color: '#94a3b8' }}>
                Times are shown as recorded by the agent. After hours means before {WORK_START}:00 or after {WORK_END}:00, the same rule the ML model uses.
              </p>

              {/* Verdict */}
              <Card icon={Gavel} iconColor="#0f172a" title="Analyst Verdict">
                <div className="flex flex-col sm:flex-row gap-2">
                  <button onClick={() => submitVerdict('true_positive')} disabled={feedback.sending}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border disabled:opacity-50"
                    style={{ background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' }}>
                    <XCircle size={13} /> Confirm threat
                  </button>
                  <button onClick={() => submitVerdict('false_positive')} disabled={feedback.sending}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border disabled:opacity-50"
                    style={{ background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }}>
                    <CheckCircle size={13} /> False alarm
                  </button>
                  <input className="input flex-1 text-xs" placeholder="Optional note…" value={feedback.note}
                    onChange={e => setFeedback(f => ({ ...f, note: e.target.value }))} />
                </div>
                {feedback.error && <p className="text-xs mt-2" style={{ color: '#dc2626' }}>{feedback.error}</p>}
                <div className="mt-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider mb-2" style={{ color: '#94a3b8' }}>Previous verdicts</p>
                  {verdicts.length === 0 ? <p className="text-xs" style={{ color: '#94a3b8' }}>No one has reviewed this user yet.</p> : (
                    <div className="space-y-1.5">
                      {verdicts.map(v => {
                        const threat = v.verdict === 'true_positive'
                        return (
                          <div key={v.id} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[11px]" style={{ background: '#f8fafc' }}>
                            {threat ? <XCircle size={12} style={{ color: '#dc2626' }} /> : <CheckCircle size={12} style={{ color: '#16a34a' }} />}
                            <span className="font-bold" style={{ color: threat ? '#dc2626' : '#16a34a' }}>{threat ? 'Confirmed threat' : 'False alarm'}</span>
                            <span className="flex-1 truncate" style={{ color: '#475569' }}>{v.notes}</span>
                            <span style={{ color: '#94a3b8' }}>{v.analyst} · {formatDate(v.created_at)}</span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}
