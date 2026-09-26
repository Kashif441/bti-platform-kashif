import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Search, ThumbsUp, ThumbsDown, Users, ChevronRight } from 'lucide-react'

const BAND_META = {
  CRITICAL: { bg: '#fef2f2', border: '#fecaca', accent: '#dc2626', badge: '#fee2e2', emoji: '🚨' },
  HIGH:     { bg: '#fff7ed', border: '#fed7aa', accent: '#ea580c', badge: '#ffedd5', emoji: '⚠️' },
  MEDIUM:   { bg: '#fefce8', border: '#fde047', accent: '#ca8a04', badge: '#fef9c3', emoji: '🔔' },
  LOW:      { bg: '#f0fdf4', border: '#bbf7d0', accent: '#16a34a', badge: '#dcfce7', emoji: '✅' },
}

function AISummary({ explain, user }) {
  const raw  = explain?.executive_summary || ''
  const band = (explain?.risk_band || user?.risk_band || 'HIGH').toUpperCase()
  const m    = BAND_META[band] || BAND_META.HIGH
  const displayScore = explain?.display_score || user?.display_score || 0

  // Parse structured format
  const scoreMatch  = raw.match(/THREAT SCORE:\s*(\d+)\/100/)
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

  const score   = scoreMatch?.[1] ?? displayScore
  const context = contextLine?.trim() || (raw && !scoreMatch ? raw : null)
  const action  = actionMatch?.[1]?.trim()

  const isStructured = indicators.length > 0

  return (
    <div style={{ border: `1.5px solid ${m.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 20 }}>

      {/* Header */}
      <div style={{ background: m.bg, padding: '14px 18px', borderBottom: `1px solid ${m.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 12, background: m.badge, border: `1px solid ${m.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0 }}>
            {m.emoji}
          </div>
          <div>
            <p style={{ fontSize: 14, fontWeight: 700, color: '#111', marginBottom: 2 }}>AI Threat Analysis</p>
            <p style={{ fontSize: 11, color: '#aaa' }}>BTI XAI Engine · SHAP-powered · Automated</p>
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <p style={{ fontSize: 28, fontWeight: 800, color: m.accent, lineHeight: 1, fontFamily: 'JetBrains Mono, monospace' }}>
            {score}<span style={{ fontSize: 13, fontWeight: 400, color: '#ccc' }}>/100</span>
          </p>
          <span style={{ fontSize: 10, fontWeight: 700, color: m.accent, background: m.badge, border: `1px solid ${m.border}`, borderRadius: 99, padding: '2px 9px', letterSpacing: '.05em' }}>{band}</span>
        </div>
      </div>

      {/* Context / insight */}
      {context && (
        <div style={{ padding: '14px 18px', background: '#fff', borderBottom: '1px solid #f3f3f3', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 3, borderRadius: 99, background: m.accent, alignSelf: 'stretch', flexShrink: 0 }} />
          <p style={{ fontSize: 13, color: '#444', lineHeight: 1.7, margin: 0 }}>{context}</p>
        </div>
      )}

      {/* Risk Indicators */}
      {isStructured && (
        <div style={{ padding: '14px 18px', background: '#fff', borderBottom: '1px solid #f3f3f3' }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 12 }}>Top Risk Indicators Detected</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8 }}>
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
        <div style={{ padding: '14px 18px', background: '#fff', borderBottom: '1px solid #f3f3f3', display: 'flex', alignItems: 'center', gap: 10 }}>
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
import AppLayout from '../components/layout/AppLayout'
import RiskGauge from '../components/charts/RiskGauge'
import AnomalyChart from '../components/charts/AnomalyChart'
import BaselineChart from '../components/charts/BaselineChart'
import SHAPChart from '../components/charts/SHAPChart'
import { RiskBadge } from '../components/ui/Badge'
import api from '../api/client'
import { scoreColor } from '../utils/format'
import { getUser } from '../utils/auth'

export default function UserProfile() {
  const { userId } = useParams()
  const navigate = useNavigate()
  const currentUser = getUser()

  // Employees have no threat analytics access — send them to their storage vault
  if (currentUser?.role === 'employee') {
    navigate('/storage', { replace: true })
    return null
  }
  const [search, setSearch] = useState('')
  const [allUsers, setAllUsers] = useState([])
  const [usersLoading, setUsersLoading] = useState(true)
  const [user, setUser] = useState(null)
  const [explain, setExplain] = useState(null)
  const [timeline, setTimeline] = useState([])
  const [baseline, setBaseline] = useState(null)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState({ verdict: '', note: '', sending: false })

  const loadUser = (uid) => {
    if (!uid) return
    setLoading(true)
    Promise.allSettled([
      api.get(`/risk/scores/${uid}/latest`),
      api.get(`/explain/user/${uid}`),
      api.get(`/anomaly/scores/${uid}/timeline`),
      api.get(`/baseline/${uid}`),
    ]).then(results => {
      setUser(results[0].value?.data || null)
      setExplain(results[1].value?.data || null)
      const rawTimeline = results[2].value?.data || []
      setTimeline(rawTimeline.map(t => ({ ...t, date: t.date || (t.timestamp ? t.timestamp.slice(0, 10) : '') })))
      setBaseline(results[3].value?.data || null)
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
    setFeedback(f => ({ ...f, sending: true }))
    api.post('/anomaly/feedback', {
      user_id: userId,
      score_id: user?.id || null,
      is_false_positive: verdict === 'false_positive',
      analyst_note: feedback.note,
    }).then(() => setFeedback({ verdict, note: '', sending: false }))
      .catch(() => setFeedback(f => ({ ...f, sending: false })))
  }

  const baselineData = baseline ? Object.entries(baseline.baseline_dimensions || {}).map(([k, v]) => ({
    dimension: k.replace(/_/g, ' '),
    baseline: v.mean || 0,
    current: v.current || 0,
  })) : []

  const filteredUsers = search.trim()
    ? allUsers.filter(u => u.user_id?.toLowerCase().includes(search.toLowerCase()))
    : allUsers

  return (
    <AppLayout title="User Behavior Analytics" subtitle="Individual threat profile & behavioral analysis" onRefresh={() => loadUser(userId)} loading={loading}>
      <div className="flex gap-4 h-full">

        {/* ── Left panel: user list ── */}
        <div className="w-64 shrink-0 flex flex-col gap-3">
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
          <div className="card flex-1 overflow-y-auto" style={{ maxHeight: 'calc(100vh - 200px)' }}>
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
                    ? 'bg-[#eef2ff] border-l-2 border-l-accent-blue'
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
                  <RiskGauge score={user?.display_score || explain?.display_score || 0} band={user?.risk_band || explain?.risk_band || 'LOW'} />
                  <p className="text-sm font-semibold text-text-primary">{userId}</p>
                  <RiskBadge band={user?.risk_band || explain?.risk_band} />
                </div>
                <div className="md:col-span-3 card p-5">
                  <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Anomaly Timeline</h3>
                  <AnomalyChart data={timeline} />
                </div>
              </div>

              {/* XAI Full Section */}
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">XAI Explainability — Why this score?</h3>
                  {explain?.risk_band && <span className="badge badge-high text-[10px]">SHAP Attribution</span>}
                </div>

                {/* Executive Summary */}
                {(explain?.executive_summary || explain || user) && (
                  <AISummary explain={explain} user={user} />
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
                            background: '#fff', border: '1px solid #ebebeb', borderRadius: 10,
                            padding: '10px 14px', display: 'flex', alignItems: 'flex-start', gap: 12,
                            boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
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
                                background: '#eef2ff', borderRadius: 99, padding: '1px 7px'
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
                  : <p className="text-text-muted text-sm text-center py-8">No session data yet — baseline will populate after events are ingested</p>}
              </div>

              {/* Analyst Feedback */}
              <div className="card p-5">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Analyst Verdict</h3>
                <div className="flex items-center gap-3">
                  <button onClick={() => submitFeedback('true_positive')} disabled={feedback.sending} className="btn-danger gap-2">
                    <ThumbsDown size={14} /> True Positive
                  </button>
                  <button onClick={() => submitFeedback('false_positive')} disabled={feedback.sending} className="btn-secondary gap-2">
                    <ThumbsUp size={14} /> False Positive
                  </button>
                  <input className="input flex-1" placeholder="Optional notes..." value={feedback.note} onChange={e => setFeedback(f => ({ ...f, note: e.target.value }))} />
                </div>
                {feedback.verdict && <p className="text-xs text-text-muted mt-2">Last verdict: <span className="text-text-primary">{feedback.verdict}</span></p>}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}
