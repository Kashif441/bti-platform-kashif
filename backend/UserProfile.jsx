import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Search, ThumbsUp, ThumbsDown, Users, ChevronRight, Wifi, WifiOff, Globe, Clock, Shield, Mail } from 'lucide-react'

const BAND_META = {
  CRITICAL: { bg: '#fef2f2', border: '#fecaca', accent: '#dc2626', badge: '#fee2e2', emoji: '🚨' },
  HIGH:     { bg: '#fff7ed', border: '#fed7aa', accent: '#ea580c', badge: '#ffedd5', emoji: '⚠️' },
  MEDIUM:   { bg: '#fefce8', border: '#fde047', accent: '#ca8a04', badge: '#fef9c3', emoji: '🔔' },
  LOW:      { bg: '#f0fdf4', border: '#bbf7d0', accent: '#16a34a', badge: '#dcfce7', emoji: '✅' },
}

function AISummary({ explain, score, band: bandProp }) {
  const raw  = explain?.executive_summary || ''
  const band = (bandProp || 'HIGH').toUpperCase()
  const m    = BAND_META[band] || BAND_META.HIGH

  // Parse structured format
  const indicators  = [...raw.matchAll(/\d+\.\s*([^\n]+)/g)].map(x => x[1].trim())
  const actionMatch = raw.match(/RECOMMENDED ACTION:\s*(.+)/)

  // Extract context paragraph: any non-empty line that isn't a header/numbered item
  const contextLine = raw.split('\n').find(l =>
    l.trim() &&
    !l.match(/^THREAT SCORE:/) &&
    !l.match(/^TOP RISK/) &&
    !l.match(/^RECOMMENDED ACTION:/) &&
    !l.match(/^\d+\./)
  )
  const context = contextLine?.trim() || (raw || null)
  const action  = actionMatch?.[1]?.trim()

  const isStructured = indicators.length > 0

  return (
    <div style={{ border: `1.5px solid ${m.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 20 }}>

      {/* Header */}
      <div style={{ background: m.bg, padding: '12px 14px', borderBottom: `1px solid ${m.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: m.badge, border: `1px solid ${m.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, flexShrink: 0 }}>
            {m.emoji}
          </div>
          <div>
            <p style={{ fontSize: 13, fontWeight: 700, color: '#111', marginBottom: 2 }}>AI Threat Analysis</p>
            <p style={{ fontSize: 11, color: '#aaa' }}>BTI XAI Engine · SHAP-powered</p>
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <p style={{ fontSize: 24, fontWeight: 800, color: m.accent, lineHeight: 1, fontFamily: 'JetBrains Mono, monospace' }}>
            {score}<span style={{ fontSize: 12, fontWeight: 400, color: '#ccc' }}>/100</span>
          </p>
          <span style={{ fontSize: 10, fontWeight: 700, color: m.accent, background: m.badge, border: `1px solid ${m.border}`, borderRadius: 99, padding: '2px 9px', letterSpacing: '.05em' }}>{band}</span>
        </div>
      </div>

      {/* Context / insight */}
      {context && (
        <div style={{ padding: '14px 18px', background: 'transparent', borderBottom: '1px solid #e8eaf0', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 3, borderRadius: 99, background: m.accent, alignSelf: 'stretch', flexShrink: 0 }} />
          <p style={{ fontSize: 13, color: '#444', lineHeight: 1.7, margin: 0 }}>{context}</p>
        </div>
      )}

      {/* Risk Indicators */}
      {isStructured && (
        <div style={{ padding: '14px 18px', background: 'transparent', borderBottom: '1px solid #e8eaf0' }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 12 }}>Top Risk Indicators Detected</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: 8 }}>
            {indicators.map((ind, i) => {
              const colonIdx = ind.indexOf(':')
              const label = colonIdx > -1 ? ind.slice(0, colonIdx).trim() : ind
              const desc  = colonIdx > -1 ? ind.slice(colonIdx + 1).trim() : ''
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, background: '#fafafa', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 12px' }}>
                  <div style={{ width: 22, height: 22, borderRadius: 7, background: m.badge, border: `1px solid ${m.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 11, fontWeight: 800, color: m.accent }}>{i + 1}</div>
                  <div>
                    <p style={{ fontSize: 12, fontWeight: 700, color: '#111', marginBottom: 2 }}>{label}</p>
                    {desc && <p style={{ fontSize: 11, color: '#777', lineHeight: 1.5 }}>{desc}</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* No explanation available yet */}
      {!context && !isStructured && (
        <div style={{ padding: '14px 18px', background: 'transparent', borderBottom: '1px solid #e8eaf0', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 16 }}>⏳</span>
          <p style={{ fontSize: 12, color: '#aaa', fontStyle: 'italic' }}>Detailed explanation will be available after the next ML pipeline run processes a high-risk event for this user.</p>
        </div>
      )}

      {/* Action */}
      <div style={{ padding: '10px 18px', background: m.bg, display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 18 }}>🎯</span>
        <div>
          <span style={{ fontSize: 10, fontWeight: 700, color: m.accent, textTransform: 'uppercase', letterSpacing: '.05em' }}>Recommended Action · </span>
          <span style={{ fontSize: 12, color: '#444', fontWeight: 500 }}>{action || 'Continue monitoring. Re-evaluate after next ML pipeline run.'}</span>
        </div>
      </div>
    </div>
  )
}
const utcDate = (iso) => iso ? new Date((!iso.endsWith('Z') && !iso.match(/[+-]\d{2}:\d{2}$/) ? iso + 'Z' : iso)) : null

import AppLayout from '../components/layout/AppLayout'
import PageBanner from '../components/ui/PageBanner'
import RiskGauge from '../components/charts/RiskGauge'
import AnomalyChart from '../components/charts/AnomalyChart'
import BaselineChart from '../components/charts/BaselineChart'
import SHAPChart from '../components/charts/SHAPChart'
import { RiskBadge } from '../components/ui/Badge'
import api from '../api/client'
import { scoreColor } from '../utils/format'
import { getUser } from '../utils/auth'

function VpnProfilePanel({ userId }) {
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
  const disconnects = events.filter(e => e.action === 'DISCONNECT')
  const afterHours  = connects.filter(e => {
    if (!e.timestamp) return false
    const h = utcDate(e.timestamp)?.getHours() ?? -1
    return h < 8 || h >= 18
  })
  const externalIPs = [...new Set(connects.filter(e => e.external).map(e => e.client_ip))]

  if (loading) return (
    <div className="card p-5">
      <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">VPN Activity</h3>
      <p className="text-sm text-text-muted text-center py-4">Loading...</p>
    </div>
  )

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Shield size={14} className="text-accent-blue" />
        <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">VPN Activity</h3>
        <span className="ml-auto text-xs text-text-muted">{events.length} events recorded</span>
      </div>

      {events.length === 0 ? (
        <p className="text-sm text-text-muted text-center py-6">No VPN activity recorded for this user.</p>
      ) : (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            {[
              { label: 'Sessions',      value: connects.length,    color: '#16a34a' },
              { label: 'Disconnects',   value: disconnects.length, color: '#6b7280' },
              { label: 'After Hours',   value: afterHours.length,  color: afterHours.length > 0 ? '#ea580c' : '#6b7280' },
              { label: 'External IPs',  value: externalIPs.length, color: externalIPs.length > 0 ? '#dc2626' : '#6b7280' },
            ].map(s => (
              <div key={s.label} style={{ background: '#fafafa', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 14px' }}>
                <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>{s.label}</p>
                <p style={{ fontSize: 22, fontWeight: 800, color: s.color }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* External IPs warning */}
          {externalIPs.length > 0 && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '10px 14px', marginBottom: 12, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <Globe size={14} style={{ color: '#dc2626', flexShrink: 0, marginTop: 1 }} />
              <div>
                <p style={{ fontSize: 12, fontWeight: 700, color: '#dc2626', marginBottom: 4 }}>External IP logins detected</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {externalIPs.map(ip => (
                    <code key={ip} style={{ fontSize: 11, background: '#fee2e2', color: '#991b1b', padding: '2px 8px', borderRadius: 6 }}>{ip}</code>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Event timeline */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {events.slice(0, 10).map(ev => {
              const isConnect = ev.action === 'CONNECT'
              const ts = utcDate(ev.timestamp)
              const h = ts ? ts.getHours() : -1
              const isAfterHours = h < 8 || h >= 18
              return (
                <div key={ev.id} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fafafa', border: '1px solid #ebebeb', borderRadius: 9, padding: '8px 12px' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: isConnect ? '#16a34a' : '#ef4444', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, fontWeight: 700, color: isConnect ? '#16a34a' : '#ef4444', width: 84, flexShrink: 0 }}>
                    {isConnect ? 'Connected' : 'Disconnected'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1, minWidth: 0 }}>
                    {isConnect ? <Wifi size={11} style={{ color: '#0f172a', flexShrink: 0 }} /> : <WifiOff size={11} style={{ color: '#9ca3af', flexShrink: 0 }} />}
                    <span style={{ fontSize: 11, color: '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.gateway || 'VPN'}</span>
                  </div>
                  {ev.client_ip && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <Globe size={10} style={{ color: ev.external ? '#dc2626' : '#9ca3af' }} />
                      <code style={{ fontSize: 10, color: ev.external ? '#dc2626' : '#6b7280' }}>{ev.client_ip}</code>
                      {ev.external && <span style={{ fontSize: 9, fontWeight: 700, color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 4, padding: '1px 5px' }}>EXT</span>}
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <Clock size={10} style={{ color: '#9ca3af' }} />
                    <span style={{ fontSize: 10, color: isAfterHours ? '#ea580c' : '#9ca3af', fontWeight: isAfterHours ? 700 : 400 }}>
                      {ts ? ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                      {isAfterHours && isConnect && ' ⚠️'}
                    </span>
                  </div>
                </div>
              )
            })}
            {events.length > 10 && (
              <p style={{ fontSize: 11, color: '#9ca3af', textAlign: 'center' }}>+{events.length - 10} more events</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function EmailProfilePanel({ userId }) {
  const [events, setEvents]   = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!userId) return
    api.get(`/connectors/gmail/activity/${userId}`)
      .then(r => setEvents((r.data || []).filter(e => e.emails_sent > 0)))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false))
  }, [userId])

  const totalSent      = events.reduce((s, e) => s + (e.emails_sent || 0), 0)
  const totalAfterHrs  = events.reduce((s, e) => s + (e.emails_after_hours || 0), 0)
  const avgAttachments = events.length > 0
    ? (events.reduce((s, e) => s + (e.avg_attachments || 0), 0) / events.length).toFixed(1)
    : 0

  if (loading) return (
    <div className="card p-5">
      <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Email Activity</h3>
      <p className="text-sm text-text-muted text-center py-4">Loading...</p>
    </div>
  )

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Mail size={14} className="text-accent-blue" />
        <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Email Activity</h3>
        <span className="ml-auto text-xs text-text-muted">{events.length} snapshots</span>
      </div>

      {events.length === 0 ? (
        <p className="text-sm text-text-muted text-center py-6">No email activity recorded yet. Enable Gmail API to start collecting.</p>
      ) : (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            {[
              { label: 'Emails Sent',    value: totalSent,      color: '#0f172a' },
              { label: 'After Hours',    value: totalAfterHrs,  color: totalAfterHrs > 0 ? '#ea580c' : '#6b7280' },
              { label: 'Avg Attachments',value: avgAttachments, color: parseFloat(avgAttachments) > 2 ? '#dc2626' : '#6b7280' },
            ].map(s => (
              <div key={s.label} style={{ background: '#fafafa', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 14px' }}>
                <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>{s.label}</p>
                <p style={{ fontSize: 22, fontWeight: 800, color: s.color }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* After-hours warning */}
          {totalAfterHrs > 0 && (
            <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '10px 14px', marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
              <Clock size={14} style={{ color: '#ea580c', flexShrink: 0 }} />
              <p style={{ fontSize: 12, fontWeight: 600, color: '#ea580c' }}>
                {totalAfterHrs} emails sent outside business hours (before 8am or after 6pm)
              </p>
            </div>
          )}

          {/* Event timeline */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {events.slice(0, 8).map(ev => {
              const ts = utcDate(ev.timestamp)
              return (
                <div key={ev.id} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fafafa', border: '1px solid #ebebeb', borderRadius: 9, padding: '8px 12px' }}>
                  <Mail size={12} style={{ color: '#0f172a', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#374151', flex: 1 }}>
                    {ev.emails_sent} sent
                    {ev.emails_after_hours > 0 && <span style={{ color: '#ea580c', marginLeft: 8 }}>⚠️ {ev.emails_after_hours} after hours</span>}
                    {ev.avg_attachments > 0 && <span style={{ color: '#6b7280', marginLeft: 8, fontWeight: 400 }}>{ev.avg_attachments} avg attachments</span>}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <Clock size={10} style={{ color: '#9ca3af' }} />
                    <span style={{ fontSize: 10, color: '#9ca3af' }}>
                      {ts ? ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export default function UserProfile() {
  const { userId } = useParams()
  const navigate = useNavigate()
  const currentUser = getUser()

  const [search, setSearch] = useState('')
  const [allUsers, setAllUsers] = useState([])
  const [usersLoading, setUsersLoading] = useState(true)
  const [user, setUser] = useState(null)
  const [explain, setExplain] = useState(null)
  const [timeline, setTimeline] = useState([])
  const [baseline, setBaseline] = useState(null)
  const [peerComparison, setPeerComparison] = useState(null)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState({ verdict: '', note: '', sending: false, saved: false, error: false })
  const [showUserList, setShowUserList] = useState(false)

  // Employees have no threat analytics access — send them to their storage vault
  useEffect(() => {
    if (currentUser?.role === 'employee') {
      navigate('/storage', { replace: true })
    }
  }, [currentUser?.role])

  const loadUser = (uid) => {
    if (!uid) return
    setLoading(true)
    setPeerComparison(null)
    Promise.allSettled([
      api.get(`/risk/scores/${uid}/latest`),
      api.get(`/explain/user/${uid}`),
      api.get(`/anomaly/scores/${uid}/timeline`),
      api.get(`/baseline/${uid}`),
      api.get(`/baseline/${uid}/peer-comparison`),
    ]).then(results => {
      setUser(results[0].value?.data || null)
      setExplain(results[1].value?.data || null)
      const rawTimeline = results[2].value?.data || []
      setTimeline(rawTimeline.map(t => ({ ...t, date: t.date || (t.timestamp ? t.timestamp.slice(0, 10) : '') })))
      setBaseline(results[3].value?.data || null)
      setPeerComparison(results[4].value?.data || null)
      setLoading(false)
    })
  }

  useEffect(() => {
    api.get('/risk/scores/top?limit=200')
      .then(r => setAllUsers(r.data || []))
      .catch(() => setAllUsers([]))
      .finally(() => setUsersLoading(false))
  }, [])

  useEffect(() => {
    // eslint-disable-next-line
    if (userId) loadUser(userId)
  }, [userId])

  const submitFeedback = (verdict) => {
    setFeedback(f => ({ ...f, sending: true, saved: false, error: false }))
    api.post('/anomaly/feedback', {
      user_id: userId,
      score_id: user?.id || null,
      is_false_positive: verdict === 'false_positive',
      analyst_note: feedback.note,
    }).then(() => setFeedback({ verdict, note: '', sending: false, saved: true, error: false }))
      .catch(() => setFeedback(f => ({ ...f, sending: false, saved: false, error: true })))
  }

  const baselineData = baseline ? Object.entries(baseline.baseline_dimensions || {}).map(([k, v]) => ({
    dimension: k.replace(/_/g, ' '),
    baseline: v.mean || 0,
    current: v.current || 0,
  })) : []

  const sidebarUser = allUsers.find(u => u.user_id === userId) || null
  const activeScore = user?.display_score ?? sidebarUser?.display_score ?? explain?.display_score ?? 0
  const activeBand  = user?.risk_band || sidebarUser?.risk_band || explain?.risk_band || 'LOW'

  const filteredUsers = search.trim()
    ? allUsers.filter(u => u.user_id?.toLowerCase().includes(search.toLowerCase()))
    : allUsers

  return (
    <AppLayout title="User Behavior Analytics" subtitle="Individual threat profile & behavioral analysis" onRefresh={() => loadUser(userId)} loading={loading}>
      <PageBanner
        icon={Users}
        title="User Behavior Analytics"
        subtitle={userId ? `Analyzing threat profile for ${userId}` : 'Individual behavioral risk profiling'}
        color="#0f172a"
      />
      {/* Mobile user list toggle */}
      <button
        onClick={() => setShowUserList(v => !v)}
        className="md:hidden mb-3 btn-secondary w-full justify-center text-xs"
      >
        <Users size={14} />
        {showUserList ? 'Hide User List' : `Show User List (${filteredUsers.length})`}
      </button>

      <div className="flex flex-col md:flex-row gap-4 h-full">

        {/* ── Left panel: user list ── */}
        <div className={`${showUserList ? 'flex' : 'hidden'} md:flex w-full md:w-64 shrink-0 flex-col gap-3`}>
          {/* Search */}
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              className="input pl-9 text-sm"
              placeholder="Search users..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          {/* User list */}
          <div className="card flex-1 overflow-y-auto min-h-0 max-h-64 md:max-h-none">
            <div className="px-4 py-2.5 border-b border-border flex items-center gap-2">
              <Users size={12} className="text-text-muted" />
              <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                {filteredUsers.length} users
              </span>
            </div>

            {usersLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3 border-b border-border">
                  <div className="w-8 h-8 rounded-full shimmer shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 shimmer rounded w-24" />
                    <div className="h-2.5 shimmer rounded w-16" />
                  </div>
                </div>
              ))
            ) : filteredUsers.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-text-muted">No users found</div>
            ) : filteredUsers.map(u => (
              <div
                key={u.user_id}
                onClick={() => navigate(`/users/${u.user_id}`)}
                className={`flex items-center gap-3 px-4 py-3 border-b border-border cursor-pointer transition-colors ${
                  userId === u.user_id
                    ? 'bg-[#f1f5f9] border-l-2 border-l-accent-blue'
                    : 'hover:bg-bg-800'
                }`}
              >
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                  style={{ background: scoreColor(u.display_score) }}
                >
                  {u.user_id?.[0]?.toUpperCase() || 'U'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">{u.user_id}</p>
                  <RiskBadge band={u.risk_band} />
                </div>
                <span className="font-mono text-xs font-semibold shrink-0" style={{ color: scoreColor(u.display_score) }}>
                  {u.display_score}
                </span>
                {userId === u.user_id && <ChevronRight size={13} className="text-accent-blue shrink-0" />}
              </div>
            ))}
          </div>
        </div>

        {/* ── Right panel: profile ── */}
        <div className="flex-1 min-w-0">
          {!userId ? (
            <div className="card p-16 text-center h-full flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-full bg-bg-800 flex items-center justify-center mb-4">
                <Users size={20} className="text-text-muted" />
              </div>
              <p className="text-sm font-medium text-text-primary mb-1">Select a user</p>
              <p className="text-sm text-text-muted">Click any user from the list to view their threat profile.</p>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => <div key={i} className="card h-40 shimmer" />)}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Top row */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="card p-5 flex flex-col items-center justify-center gap-2">
                  <RiskGauge score={activeScore} band={activeBand} />
                  <p className="text-sm font-semibold text-text-primary">{userId}</p>
                  <RiskBadge band={activeBand} />
                </div>
                <div className="md:col-span-3 card p-5">
                  <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Anomaly Signal Timeline <span className="normal-case font-normal text-text-muted">(fused ML detector output, 0–100%)</span></h3>
                  <AnomalyChart data={timeline} />
                </div>
              </div>

              {/* XAI Full Section */}
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">XAI Explainability: Why this score?</h3>
                  {explain?.risk_band && <span className="badge badge-high text-[10px]">SHAP Attribution</span>}
                </div>

                {/* Executive Summary */}
                {(explain?.executive_summary || explain || user) && (
                  <AISummary explain={explain} score={activeScore} band={activeBand} />
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* SHAP Chart */}
                  <div>
                    <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 12 }}>Feature Attribution (SHAP)</p>
                    {explain?.top_features?.length
                      ? <SHAPChart features={explain.top_features} />
                      : <p className="text-text-muted text-sm text-center py-8">No SHAP data available</p>}
                  </div>

                  {/* MITRE ATT&CK */}
                  <div>
                    <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 12 }}>MITRE ATT&CK Mapping</p>
                    {explain?.mitre_ttps?.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {explain.mitre_ttps.map((ttp, i) => (
                          <div key={i} style={{
                            background: '#fff', border: '1px solid #d4d6e8', borderRadius: 12,
                            padding: '10px 14px', display: 'flex', alignItems: 'flex-start', gap: 12,
                            boxShadow: '0 2px 8px rgba(100,100,160,0.07)'
                          }}>
                            <div style={{
                              background: '#fef2f2', border: '1px solid #fecaca',
                              borderRadius: 7, padding: '4px 8px', flexShrink: 0
                            }}>
                              <p style={{ fontSize: 10, fontWeight: 800, color: '#dc2626', fontFamily: 'monospace' }}>{ttp.technique_id}</p>
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <p style={{ fontSize: 12, fontWeight: 600, color: '#111', marginBottom: 2 }}>{ttp.technique_name}</p>
                              <span style={{
                                fontSize: 10, fontWeight: 600, color: '#6366f1',
                                background: '#f1f5f9', borderRadius: 99, padding: '1px 7px'
                              }}>{ttp.tactic}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-text-muted text-sm text-center py-8">No MITRE mapping available</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Baseline */}
              <div className="card p-5">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Behavioral Baseline (14-Day)</h3>
                {baselineData.some(d => d.current > 0)
                  ? <BaselineChart data={baselineData} />
                  : <p className="text-text-muted text-sm text-center py-8">No session data yet. Baseline will populate after events are ingested.</p>}
              </div>

              {/* Peer Group Comparison */}
              {peerComparison && (
                <div className="card p-5">
                  <div className="flex items-center gap-2 mb-1">
                    <Users size={14} className="text-accent-blue" />
                    <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Peer Group Comparison</h3>
                    {peerComparison.department && (
                      <span className="ml-auto text-xs text-text-muted">
                        Dept: <span className="text-text-primary font-medium">{peerComparison.department}</span>
                        {' · '}{peerComparison.peer_count} peer{peerComparison.peer_count !== 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-text-muted mb-4">
                    How this user compares to colleagues in the same department
                  </p>
                  {peerComparison.peer_count === 0 ? (
                    <p className="text-sm text-text-muted text-center py-6">
                      No department peers with enough data yet. Comparison will appear once peers have 3+ days of activity.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {peerComparison.comparisons.map(c => {
                        const ratio = c.ratio
                        const isHigh = ratio !== null && ratio > 1.5
                        const isLow  = ratio !== null && ratio < 0.5
                        const barPct = ratio !== null ? Math.min(ratio * 50, 100) : 50
                        const barColor = isHigh ? '#ef4444' : isLow ? '#22c55e' : '#3b82f6'
                        return (
                          <div key={c.metric}>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs text-text-secondary">{c.label}</span>
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-text-muted font-mono">
                                  User: <span className="text-text-primary">{c.user_mean}</span>
                                  {' vs Peers: '}<span className="text-text-primary">{c.peer_mean}</span>
                                </span>
                                {ratio !== null ? (
                                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                    isHigh ? 'bg-red-500/10 text-red-400' :
                                    isLow  ? 'bg-green-500/10 text-green-400' :
                                             'bg-blue-500/10 text-blue-400'
                                  }`}>
                                    {ratio === 1.0 ? 'avg' : `${ratio}×`}
                                  </span>
                                ) : (
                                  <span className="text-xs text-text-muted px-2">no peer data</span>
                                )}
                              </div>
                            </div>
                            <div className="h-1.5 rounded-full bg-bg-900 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-500"
                                style={{ width: `${barPct}%`, background: barColor }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* VPN Activity */}
              <VpnProfilePanel userId={userId} />
              <EmailProfilePanel userId={userId} />

              {/* Analyst Feedback */}
              <div className="card p-5">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Analyst Verdict</h3>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                  <div className="flex gap-2">
                    <button onClick={() => submitFeedback('true_positive')} disabled={feedback.sending} className="btn-danger gap-2 flex-1 sm:flex-none justify-center">
                      <ThumbsDown size={14} /> True Positive
                    </button>
                    <button onClick={() => submitFeedback('false_positive')} disabled={feedback.sending} className="btn-secondary gap-2 flex-1 sm:flex-none justify-center">
                      <ThumbsUp size={14} /> False Positive
                    </button>
                  </div>
                  <input className="input flex-1" placeholder="Optional notes..." value={feedback.note} onChange={e => setFeedback(f => ({ ...f, note: e.target.value }))} />
                </div>
                {feedback.saved && <p className="text-xs text-green-500 mt-2">Saved. Verdict: <span className="font-medium">{feedback.verdict.replace('_', ' ')}</span></p>}
                {feedback.error && <p className="text-xs text-red-500 mt-2">Failed to save. Please try again.</p>}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}
