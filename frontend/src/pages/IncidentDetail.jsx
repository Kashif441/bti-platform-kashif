import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Send, Download, Calendar, Clock, AlertTriangle, CheckCircle,
  FileText, ChevronRight, UserCheck, Activity, XCircle, Shield, RotateCcw,
  ExternalLink, MessageSquare, Bell, X,
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge } from '../components/ui/Badge'
import SHAPChart from '../components/charts/SHAPChart'
import api from '../api/client'
import { formatDate } from '../utils/format'

const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

const DUMMY_INCIDENT = {
  id: 1, case_number: 'INC-20261130-001', user_id: 'JTM0223', severity: 'CRITICAL', status: 'OPEN',
  risk_score: 91, assigned_to: 'analyst@bti.local', created_at: '2026-11-30T08:14:00Z',
  title: 'Exfiltration attempt via USB - Large data transfer detected',
  summary: 'Signal A=0.91. User copied 2.3 GB of sensitive files to an unregistered USB device during after-hours period. Baseline deviation 3.1× above department average.',
}
const DUMMY_NOTES = [
  { id: 1, author: 'analyst@bti.local', note: 'Reviewing USB activity logs. Device serial not in approved inventory.', created_at: '2026-11-30T09:30:00Z' },
  { id: 2, author: 'it_head@bti.local', note: 'User has been notified and device quarantined. Awaiting HR input.', created_at: '2026-11-30T11:15:00Z' },
]
const DUMMY_TIMELINE = [
  { id: 1, type: 'opened', actor: 'system',              note: 'Incident automatically opened', created_at: '2026-11-30T08:14:00Z' },
  { id: 2, type: 'note',   actor: 'analyst@bti.local',   note: 'Reviewing USB activity logs.',  created_at: '2026-11-30T09:30:00Z' },
  { id: 3, type: 'note',   actor: 'it_head@bti.local',   note: 'Device quarantined.',           created_at: '2026-11-30T11:15:00Z' },
]

const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca', rgb: '220,38,38' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa', rgb: '234,88,12' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047', rgb: '202,138,4' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', rgb: '22,163,74' },
}

const STATUS_COLORS = {
  open:          { bg: '#fef2f2', border: '#fecaca', color: '#dc2626' },
  investigating: { bg: '#fff7ed', border: '#fed7aa', color: '#ea580c' },
  contained:     { bg: '#fefce8', border: '#fde68a', color: '#ca8a04' },
  resolved:      { bg: '#f0fdf4', border: '#bbf7d0', color: '#16a34a' },
  dismissed:     { bg: '#f8fafc', border: '#e2e8f0', color: '#64748b' },
  closed:        { bg: '#f8fafc', border: '#e2e8f0', color: '#64748b' },
}

const STATUSES = [
  { key: 'open',          label: 'Open',          icon: AlertTriangle },
  { key: 'investigating', label: 'Investigating', icon: Activity },
  { key: 'contained',     label: 'Contained',     icon: Shield },
  { key: 'resolved',      label: 'Resolved',      icon: CheckCircle },
]

const NEXT_STATUSES = {
  open:          ['investigating'],
  investigating: ['contained', 'dismissed'],
  contained:     ['resolved', 'dismissed'],
  resolved:      ['open'],
  dismissed:     ['open'],
  closed:        ['open'],
}

const humanizeSummary = (s) =>
  s?.replace(/Signal A=([\d.]+)/i, (_, v) => `Anomaly score ${Number(v).toFixed(2)}`)

const apiError = (e, fallback) => e?.response?.data?.detail || fallback

function StatusPipeline({ current }) {
  const norm = current?.toLowerCase()
  const dismissed = norm === 'dismissed'
  const currentIdx = norm === 'closed' ? STATUSES.length - 1 : STATUSES.findIndex(s => s.key === norm)

  const pill = (key, label, Icon, state, sc) => {
    const styles = {
      active:  { bg: sc.bg, border: sc.border, color: sc.color, weight: 700, shadow: `0 1px 6px ${sc.color}33` },
      done:    { bg: '#f0fdf4', border: '#bbf7d0', color: '#16a34a', weight: 600, shadow: 'none' },
      pending: { bg: '#ffffff', border: '#e2e8f0', color: '#64748b', weight: 600, shadow: 'none' },
    }[state]
    return (
      <div key={key} style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '6px 13px', borderRadius: 99,
        background: styles.bg, border: `1px solid ${styles.border}`, boxShadow: styles.shadow,
      }}>
        {state === 'done' ? <CheckCircle size={13} style={{ color: styles.color }} /> : <Icon size={13} style={{ color: styles.color }} />}
        <span style={{ fontSize: 12, fontWeight: styles.weight, color: styles.color }}>{label}</span>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {STATUSES.map((s, i) => {
        const state = dismissed ? 'pending' : i < currentIdx ? 'done' : i === currentIdx ? 'active' : 'pending'
        return (
          <div key={s.key} style={{ display: 'flex', alignItems: 'center' }}>
            {pill(s.key, s.label, s.icon, state, STATUS_COLORS[s.key])}
            {i < STATUSES.length - 1 && (
              <ChevronRight size={14} style={{ color: '#94a3b8', margin: '0 3px' }} />
            )}
          </div>
        )
      })}
      {dismissed && (
        <>
          <div className="w-px h-5 bg-slate-200" style={{ margin: '0 10px' }} />
          {pill('dismissed', 'Dismissed', XCircle, 'active', { bg: '#f1f5f9', border: '#cbd5e1', color: '#475569' })}
        </>
      )}
    </div>
  )
}

function ScoreRing({ score = 0, band }) {
  const b    = BAND[(band || 'LOW').toUpperCase()] || BAND.LOW
  const r    = 28
  const circ = 2 * Math.PI * r
  const pct  = Math.min(Math.max(score, 0), 100) / 100
  return (
    <div style={{ position: 'relative', width: 72, height: 72, flexShrink: 0 }}>
      <svg width={72} height={72} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={36} cy={36} r={r} fill="none" stroke="#f1f5f9" strokeWidth={6} />
        <circle cx={36} cy={36} r={r} fill="none" stroke={b.color} strokeWidth={6}
          strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)} strokeLinecap="round" />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontSize: 16, fontWeight: 800, color: b.color, lineHeight: 1 }}>{score}</span>
        <span style={{ fontSize: 8, color: '#94a3b8', fontWeight: 600, marginTop: 1, letterSpacing: '0.05em' }}>RISK</span>
      </div>
    </div>
  )
}

function ScoreBlock({ label, hint, children }) {
  return (
    <div className="flex flex-col items-center gap-1" title={hint}>
      {children}
      <span className="text-[9px] font-bold uppercase tracking-wider text-center" style={{ color: '#94a3b8', maxWidth: 84 }}>{label}</span>
    </div>
  )
}

function NoteBubble({ note }) {
  const author   = note.author || 'Unknown'
  const initials = author.split(/[\s@._]/).filter(Boolean).map(w => w[0]).join('').toUpperCase().slice(0, 2)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <div style={{
        width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: '#0891b2',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 10, fontWeight: 700, color: '#fff' }}>{initials}</span>
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#0f172a' }}>{author}</span>
          {note.created_at && <span style={{ fontSize: 10, color: '#94a3b8' }}>{formatDate(note.created_at)}</span>}
        </div>
        <div style={{ background: '#ffffff', border: '1px solid #f1f5f9', borderRadius: '4px 12px 12px 12px', padding: '8px 12px' }}>
          <p style={{ fontSize: 13, color: '#0f172a', margin: 0, lineHeight: 1.5 }}>{note.note || note.content}</p>
        </div>
      </div>
    </div>
  )
}

function CardHeader({ icon: Icon, iconColor, title, right }) {
  return (
    <div className="flex items-center gap-2 px-5 py-3.5" style={{ borderBottom: '1px solid #f1f5f9' }}>
      <Icon size={13} style={{ color: iconColor }} />
      <span className="text-xs font-bold uppercase tracking-wider" style={{ color: '#64748b' }}>{title}</span>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  )
}

const TIMELINE_ICON = {
  opened: { icon: FileText,      color: '#0f172a', bg: '#f1f5f9' },
  status: { icon: Activity,      color: '#ea580c', bg: '#fff7ed' },
  note:   { icon: MessageSquare, color: '#0891b2', bg: '#f0f9ff' },
}

export default function IncidentDetail() {
  const { incidentId } = useParams()
  const navigate       = useNavigate()
  const [inc, setInc]             = useState(null)
  const [explain, setExplain]     = useState(null)
  const [notes, setNotes]         = useState([])
  const [timeline, setTimeline]   = useState([])
  const [userAlerts, setUserAlerts] = useState([])
  const [currentRisk, setCurrentRisk] = useState(null)
  const [note, setNote]           = useState('')
  const [loading, setLoading]     = useState(true)
  const [busy, setBusy]           = useState(false)
  const [sending, setSending]     = useState(false)
  const [error, setError]         = useState('')

  const loadTimeline = useCallback(() => {
    api.get(`/incidents/${incidentId}/timeline`)
      .then(r => setTimeline(r.data?.length ? r.data : DUMMY_TIMELINE))
      .catch(() => setTimeline(DUMMY_TIMELINE))
  }, [incidentId])

  useEffect(() => {
    Promise.allSettled([
      api.get(`/incidents/${incidentId}`),
      api.get(`/incidents/${incidentId}/notes`),
    ]).then(([ir, nr]) => {
      const incident = ir.value?.data || DUMMY_INCIDENT
      setInc(incident)
      setNotes(((nr.value?.data || DUMMY_NOTES) || []).filter(n => n.created_at))
      if (incident?.user_id) {
        api.get(`/explain/user/${incident.user_id}`)
          .then(r => setExplain(r.data?.is_synthetic ? null : r.data))
          .catch(() => setExplain(null))
        api.get(`/risk/scores/${encodeURIComponent(incident.user_id)}/latest`)
          .then(r => setCurrentRisk(r.data))
          .catch(() => setCurrentRisk(null))
        api.get('/alerts', { params: { user_id: incident.user_id, include_acknowledged: true, limit: 200 } })
          .then(r => setUserAlerts((r.data || []).filter(a => a.user_id === incident.user_id)))
          .catch(() => setUserAlerts([]))
      }
      setLoading(false)
    })
    loadTimeline()
  }, [incidentId, loadTimeline])

  const addNote = () => {
    const text = note.trim()
    if (!text || sending) return
    setSending(true)
    setError('')
    api.post(`/incidents/${incidentId}/notes`, { content: text })
      .then(r => { setNotes(n => [...n, r.data]); setNote(''); loadTimeline() })
      .catch(e => setError(apiError(e, 'Could not save the note. Please try again.')))
      .finally(() => setSending(false))
  }

  const updateStatus = (newStatus) => {
    setBusy(true)
    setError('')
    api.put(`/incidents/${incidentId}/status`, { status: newStatus })
      .then(() => {
        setInc(i => ({ ...i, status: newStatus.toUpperCase(), updated_at: new Date().toISOString() }))
        loadTimeline()
      })
      .catch(e => setError(apiError(e, 'Could not update the status. Please try again.')))
      .finally(() => setBusy(false))
  }

  const exportPdf = async () => {
    setError('')
    try {
      const res = await api.get(`/incidents/${incidentId}/export`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url; a.download = `BTI_Incident_${incidentId}.pdf`; a.click()
      URL.revokeObjectURL(url)
    } catch {
      setError('Could not export the PDF. Please try again.')
    }
  }

  if (loading) return (
    <AppLayout title="Loading...">
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-32 shimmer rounded-2xl" />)}
      </div>
    </AppLayout>
  )

  if (!inc) return (
    <AppLayout title="Not Found">
      <p className="text-center py-20" style={{ color: '#94a3b8' }}>Incident not found.</p>
    </AppLayout>
  )

  const norm         = inc.status?.toLowerCase()
  const band         = (inc.severity || 'LOW').toUpperCase()
  const b            = BAND[band] || BAND.LOW
  const score        = Math.round(inc.risk_score || 0)
  const execSummary  = explain?.executive_summary
  const nextStatuses = NEXT_STATUSES[norm] || []
  const alertCounts  = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(k => [k, userAlerts.filter(a => a.risk_band === k).length])
  const profileUrl   = `/users/${encodeURIComponent(inc.user_id)}`

  return (
    <AppLayout title={`Case ${inc.case_number}`} subtitle={`Subject: ${inc.user_id}`}>
      <div className="space-y-4">

        {/* ── Top bar ── */}
        <div className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between gap-3" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-3 min-w-0 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
            <button onClick={() => navigate(-1)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors hover:bg-bg-800 shrink-0"
              style={{ color: '#0f172a' }}>
              <ArrowLeft size={13} /> Back
            </button>
            <div className="w-px h-5 bg-slate-200 shrink-0" />
            <div className="shrink-0"><StatusPipeline current={inc.status} /></div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {nextStatuses.map(s => {
              const reopen = s === 'open'
              const sc = reopen ? { bg: '#eff6ff', border: '#bfdbfe', color: '#2563eb' } : STATUS_COLORS[s]
              return (
                <button key={s} onClick={() => updateStatus(s)} disabled={busy}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all hover:opacity-90 active:scale-95 disabled:opacity-50"
                  style={{ background: sc.bg, color: sc.color, borderColor: sc.border, boxShadow: `0 1px 4px ${sc.color}26` }}>
                  {reopen ? <RotateCcw size={12} /> : <ChevronRight size={12} />}
                  {reopen ? 'Reopen case' : `Mark as ${s[0].toUpperCase() + s.slice(1)}`}
                </button>
              )
            })}
            <button onClick={exportPdf}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all hover:opacity-90 active:scale-95"
              style={{ background: '#f0f9ff', color: '#0891b2', borderColor: '#bae6fd', boxShadow: '0 1px 4px rgba(8,145,178,0.12)' }}>
              <Download size={12} /> Export PDF
            </button>
          </div>
        </div>

        {/* ── Error banner ── */}
        {error && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold"
            style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>
            <AlertTriangle size={14} />
            <span className="flex-1">{error}</span>
            <button onClick={() => setError('')} className="p-0.5 rounded hover:bg-red-100"><X size={13} /></button>
          </div>
        )}

        {/* ── Hero card ── */}
        <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
          <div style={{ height: 4, background: `linear-gradient(90deg, ${b.color}, rgba(${b.rgb},0.35))` }} />
          <div className="px-6 py-5 flex items-center gap-5 flex-wrap">
            <div className="flex items-start gap-4">
              <ScoreBlock label="At detection" hint="Score recorded when this incident was created. It does not change afterwards.">
                <ScoreRing score={score} band={band} />
              </ScoreBlock>
              <ScoreBlock label="Current risk" hint="Latest combined risk score (all signals), same as the user profile">
                {currentRisk ? (
                  <ScoreRing score={currentRisk.display_score} band={currentRisk.risk_band} />
                ) : (
                  <div className="w-[72px] h-[72px] rounded-full flex items-center justify-center text-center text-[10px] font-semibold"
                    style={{ border: '6px solid #f1f5f9', color: '#94a3b8' }}>
                    Not<br />scored
                  </div>
                )}
              </ScoreBlock>
            </div>

            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg" style={{ background: '#f1f5f9', color: '#0f172a' }}>
                  {inc.case_number}
                </span>
                <RiskBadge band={inc.severity} />
              </div>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                  style={{ background: b.color }}>
                  {(inc.user_id || '?')[0]?.toUpperCase()}
                </div>
                <button onClick={() => navigate(profileUrl)}
                  className="text-base font-bold hover:underline" style={{ color: '#0f172a' }}>
                  {inc.user_id}
                </button>
                <button onClick={() => navigate(profileUrl)}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors hover:bg-bg-800"
                  style={{ color: '#0891b2' }}>
                  View profile <ExternalLink size={10} />
                </button>
              </div>
              {inc.summary && (
                <p className="text-xs leading-relaxed" style={{ color: '#64748b', maxWidth: 560 }}>{humanizeSummary(inc.summary)}</p>
              )}
            </div>

            <div className="flex gap-6 flex-wrap">
              {[
                { icon: UserCheck, label: 'Assigned', value: inc.assigned_to || 'Unassigned', muted: !inc.assigned_to },
                { icon: Calendar,  label: 'Opened',   value: formatDate(inc.created_at) },
                { icon: Clock,     label: 'Updated',  value: inc.updated_at ? formatDate(inc.updated_at) : 'Not yet' , muted: !inc.updated_at },
              ].map(({ icon: Icon, label, value, muted }) => (
                <div key={label}>
                  <div className="flex items-center gap-1 mb-0.5">
                    <Icon size={10} style={{ color: '#94a3b8' }} />
                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{label}</span>
                  </div>
                  <span className="text-xs font-semibold" style={{ color: muted ? '#94a3b8' : '#0f172a', fontStyle: muted ? 'italic' : 'normal' }}>
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Main grid ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

          {/* ── Left column ── */}
          <div className="lg:col-span-1 space-y-4">

            {/* User alert activity */}
            <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
              <CardHeader icon={Bell} iconColor={b.color} title="User Alert Activity"
                right={<span className="text-[11px] font-semibold" style={{ color: '#94a3b8' }}>{userAlerts.length} total</span>} />
              <div className="grid grid-cols-4 gap-2 px-5 pt-4">
                {alertCounts.map(([k, n]) => (
                  <div key={k} className="rounded-xl py-2 text-center" style={{ background: BAND[k].bg }}>
                    <div className="text-base font-bold leading-none" style={{ color: BAND[k].color }}>{n}</div>
                    <div className="text-[9px] font-bold uppercase tracking-wider mt-1" style={{ color: BAND[k].color }}>{k}</div>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3">
                {userAlerts.length === 0 ? (
                  <p className="text-xs py-3 text-center" style={{ color: '#94a3b8' }}>No alerts recorded for this user.</p>
                ) : userAlerts.slice(0, 4).map((a, idx, arr) => {
                  const ab = BAND[a.risk_band] || BAND.LOW
                  return (
                    <div key={a.id} className="flex items-center gap-2.5 py-2"
                      style={idx < arr.length - 1 ? { borderBottom: '1px solid #f8fafc' } : {}}>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: ab.color }} />
                      <span className="text-xs font-semibold" style={{ color: ab.color }}>{a.risk_score}</span>
                      <span className="text-[11px] flex-1 truncate" style={{ color: '#64748b' }}>{formatDate(a.created_at)}</span>
                      {a.resolved_at && <span className="text-[10px] font-semibold" style={{ color: '#16a34a' }}>Acked</span>}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Executive Summary */}
            {execSummary && (
              <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
                <CardHeader icon={FileText} iconColor={b.color} title="Executive Summary" />
                <div className="px-5 py-4">
                  <p className="text-xs leading-relaxed whitespace-pre-line" style={{ color: '#475569' }}>{execSummary}</p>
                </div>
              </div>
            )}

            {/* Timeline */}
            <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
              <CardHeader icon={Clock} iconColor={b.color} title="Case Timeline" />
              <div className="px-5 py-4">
                {timeline.length === 0 ? (
                  <p className="text-xs text-center py-3" style={{ color: '#94a3b8' }}>No activity yet.</p>
                ) : (
                  <ol className="relative">
                    {timeline.map((ev, idx) => {
                      const t = TIMELINE_ICON[ev.type] || TIMELINE_ICON.opened
                      const Icon = t.icon
                      const last = idx === timeline.length - 1
                      return (
                        <li key={idx} className="flex gap-3 relative" style={{ paddingBottom: last ? 0 : 14 }}>
                          {!last && <span className="absolute" style={{ left: 13, top: 28, bottom: 0, width: 1, background: '#e2e8f0' }} />}
                          <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: t.bg }}>
                            <Icon size={12} style={{ color: t.color }} />
                          </div>
                          <div className="min-w-0 pt-0.5">
                            <p className="text-xs font-semibold" style={{ color: '#0f172a' }}>{ev.detail}</p>
                            <p className="text-[10px] truncate" style={{ color: '#94a3b8' }}>
                              {ev.actor}{ev.created_at ? ` · ${formatDate(ev.created_at)}` : ''}
                            </p>
                          </div>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </div>
            </div>
          </div>

          {/* ── Right column ── */}
          <div className="lg:col-span-2 space-y-4">

            {explain?.top_features?.length > 0 && (
              <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
                <CardHeader icon={Activity} iconColor={b.color} title="Behavioural Risk Indicators"
                  right={<span className="text-[10px] font-medium" style={{ color: '#94a3b8' }}>SHAP Analysis</span>} />
                <div className="px-5 py-4">
                  <SHAPChart features={explain.top_features} />
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
              <CardHeader icon={MessageSquare} iconColor="#0891b2" title="Investigation Notes"
                right={
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                    style={{ background: '#f0f9ff', color: '#0891b2', border: '1px solid #bae6fd' }}>
                    {notes.length}
                  </span>
                } />

              <div className="px-5 py-4" style={{ background: '#fafafa' }}>
                <div style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, paddingRight: 4 }}>
                  {notes.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 gap-2">
                      <div className="w-10 h-10 rounded-2xl flex items-center justify-center" style={{ background: '#f1f5f9' }}>
                        <MessageSquare size={18} style={{ color: '#cbd5e1' }} />
                      </div>
                      <p className="text-xs font-medium" style={{ color: '#94a3b8' }}>No notes yet</p>
                      <p className="text-[11px]" style={{ color: '#cbd5e1' }}>Add your first investigation note below</p>
                    </div>
                  ) : notes.map((n, i) => <NoteBubble key={n.id ?? i} note={n} />)}
                </div>
              </div>

              <div className="px-5 py-4" style={{ borderTop: '1px solid #f1f5f9' }}>
                <div className="flex gap-2 items-end">
                  <textarea
                    className="input"
                    placeholder="Add an investigation note..."
                    value={note}
                    rows={2}
                    onChange={e => setNote(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), addNote())}
                    style={{ flex: 1, resize: 'none', lineHeight: 1.5, fontSize: 13 }}
                  />
                  <button onClick={addNote} disabled={sending || !note.trim()} className="btn-primary disabled:opacity-50"
                    style={{ padding: '10px 14px', alignSelf: 'stretch' }}>
                    <Send size={14} />
                  </button>
                </div>
                <p className="text-[10px] mt-1.5" style={{ color: '#94a3b8' }}>Enter to submit · Shift+Enter for new line</p>
              </div>
            </div>

          </div>
        </div>
      </div>
    </AppLayout>
  )
}
