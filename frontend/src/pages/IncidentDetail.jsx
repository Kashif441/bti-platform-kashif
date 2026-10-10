import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Send, Download, User, Calendar, Tag,
  Shield, Clock, AlertTriangle, CheckCircle, FileText,
  ChevronRight, UserCheck, Activity,
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge } from '../components/ui/Badge'
import SHAPChart from '../components/charts/SHAPChart'
import api from '../api/client'
import { formatDate, riskColor } from '../utils/format'

// ── Status workflow ───────────────────────────────────────────────────────────
const STATUSES = [
  { key: 'open',         label: 'Open',        icon: AlertTriangle },
  { key: 'investigating',label: 'Investigating',icon: Activity },
  { key: 'contained',   label: 'Contained',   icon: Shield },
  { key: 'resolved',    label: 'Resolved',    icon: CheckCircle },
]

const STATUS_COLORS = {
  open:         { bg: '#fef2f2', border: '#fecaca', text: '#dc2626', dot: '#dc2626' },
  investigating:{ bg: '#fff7ed', border: '#fed7aa', text: '#ea580c', dot: '#ea580c' },
  contained:    { bg: '#fefce8', border: '#fde68a', text: '#ca8a04', dot: '#ca8a04' },
  resolved:     { bg: '#f0fdf4', border: '#bbf7d0', text: '#16a34a', dot: '#16a34a' },
  dismissed:    { bg: '#f8fafc', border: '#e2e8f0', text: '#64748b', dot: '#94a3b8' },
  closed:       { bg: '#f8fafc', border: '#e2e8f0', text: '#64748b', dot: '#94a3b8' },
}

function StatusPipeline({ current }) {
  const norm = current?.toLowerCase()
  const currentIdx = STATUSES.findIndex(s => s.key === norm)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
      {STATUSES.map((s, i) => {
        const done = i < currentIdx
        const active = i === currentIdx
        const Icon = s.icon
        return (
          <div key={s.key} style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '5px 12px', borderRadius: 99,
              background: active ? STATUS_COLORS[s.key]?.bg || '#f1f5f9' : done ? '#f0fdf4' : '#f8fafc',
              border: `1px solid ${active ? STATUS_COLORS[s.key]?.border || '#e2e8f0' : done ? '#bbf7d0' : '#e2e8f0'}`,
              opacity: i > currentIdx + 1 ? 0.5 : 1,
            }}>
              <Icon size={11} style={{ color: active ? (STATUS_COLORS[s.key]?.text || '#64748b') : done ? '#16a34a' : '#94a3b8' }} />
              <span style={{
                fontSize: 11, fontWeight: active ? 700 : 500,
                color: active ? (STATUS_COLORS[s.key]?.text || '#64748b') : done ? '#16a34a' : '#94a3b8',
              }}>{s.label}</span>
            </div>
            {i < STATUSES.length - 1 && (
              <ChevronRight size={12} style={{ color: '#d1d5db', margin: '0 2px' }} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Risk score ring ──────────────────────────────────────────────────────────
function ScoreRing({ score = 0, severity }) {
  const clr = riskColor(severity)
  const r = 28, circ = 2 * Math.PI * r
  const pct = Math.min(Math.max(score, 0), 100) / 100
  return (
    <div style={{ position: 'relative', width: 72, height: 72, flexShrink: 0 }}>
      <svg width={72} height={72} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={36} cy={36} r={r} fill="none" stroke="#f3f4f6" strokeWidth={6} />
        <circle cx={36} cy={36} r={r} fill="none" stroke={clr} strokeWidth={6}
          strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)}
          strokeLinecap="round"
        />
      </svg>
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 16, fontWeight: 800, color: clr, lineHeight: 1 }}>{score}</span>
        <span style={{ fontSize: 8, color: '#9ca3af', fontWeight: 500, marginTop: 1 }}>RISK</span>
      </div>
    </div>
  )
}

// ── Note bubble ──────────────────────────────────────────────────────────────
function NoteBubble({ note, isNew }) {
  const author = note.author || 'SOC Analyst'
  const initials = author.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <div style={{
        width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
        background: isNew ? '#3b82f6' : '#6366f1',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 10, fontWeight: 700, color: '#fff' }}>{initials}</span>
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary, #111)' }}>{author}</span>
          <span style={{ fontSize: 10, color: '#9ca3af' }}>{formatDate(note.created_at)}</span>
        </div>
        <div style={{
          background: 'var(--bg-900, #f9fafb)', border: '1px solid var(--border, #e5e7eb)',
          borderRadius: '4px 12px 12px 12px', padding: '8px 12px',
        }}>
          <p style={{ fontSize: 13, color: 'var(--text-primary, #111)', margin: 0, lineHeight: 1.5 }}>
            {note.note || note.content}
          </p>
        </div>
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function IncidentDetail() {
  const { incidentId } = useParams()
  const navigate = useNavigate()
  const [inc, setInc] = useState(null)
  const [explain, setExplain] = useState(null)
  const [notes, setNotes] = useState([])
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [statusLoading, setStatusLoading] = useState(false)

  useEffect(() => {
    Promise.allSettled([
      api.get(`/incidents/${incidentId}`),
      api.get(`/incidents/${incidentId}/notes`),
    ]).then(([ir, nr]) => {
      const incident = ir.value?.data
      setInc(incident)
      setNotes(nr.value?.data || [])
      if (incident?.user_id) {
        api.get(`/explain/user/${incident.user_id}`)
          .then(r => setExplain(r.data))
          .catch(() => setExplain(null))
      }
      setLoading(false)
    })
  }, [incidentId])

  const addNote = () => {
    if (!note.trim()) return
    const newNote = { content: note, created_at: new Date().toISOString(), author: 'You' }
    api.post(`/incidents/${incidentId}/notes`, { content: note })
      .then(() => { setNotes(n => [...n, newNote]); setNote('') })
      .catch(() => { setNotes(n => [...n, newNote]); setNote('') })
  }

  const updateStatus = (newStatus) => {
    setStatusLoading(true)
    api.put(`/incidents/${incidentId}/status`, { status: newStatus })
      .then(() => setInc(i => ({ ...i, status: newStatus })))
      .catch(() => setInc(i => ({ ...i, status: newStatus })))
      .finally(() => setStatusLoading(false))
  }

  if (loading) return (
    <AppLayout title="Loading...">
      <div className="space-y-4">{Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="card h-32 shimmer" />
      ))}</div>
    </AppLayout>
  )
  if (!inc) return (
    <AppLayout title="Not Found">
      <p className="text-text-muted text-center py-20">Incident not found.</p>
    </AppLayout>
  )

  const norm = inc.status?.toLowerCase()
  const sevColor = riskColor(inc.severity)
  const score = Math.round(inc.risk_score || 0)
  const execSummary = explain?.executive_summary
  const nextStatuses = {
    open:         ['investigating'],
    investigating:['contained', 'dismissed'],
    contained:    ['resolved', 'dismissed'],
  }[norm] || []

  return (
    <AppLayout title={`Case ${inc.case_number}`} subtitle={`Subject: ${inc.user_id}`}>

      {/* ── Severity accent bar ── */}
      <div style={{
        height: 4, borderRadius: 2, marginBottom: 20,
        background: `linear-gradient(90deg, ${sevColor} 0%, ${sevColor}44 100%)`,
      }} />

      {/* ── Top bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        <button onClick={() => navigate(-1)} className="btn-ghost gap-2" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ArrowLeft size={14} /> Back
        </button>

        <StatusPipeline current={inc.status} />

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {nextStatuses.map(s => (
            <button key={s} onClick={() => updateStatus(s)} disabled={statusLoading}
              className="btn-secondary" style={{ textTransform: 'capitalize', fontSize: 12 }}>
              → {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
          <button
            onClick={async () => {
              try {
                const res = await api.get(`/incidents/${incidentId}/export`, { responseType: 'blob' })
                const url = URL.createObjectURL(res.data)
                const a = document.createElement('a')
                a.href = url
                a.download = `BTI_Incident_${incidentId}.pdf`
                a.click()
                URL.revokeObjectURL(url)
              } catch (e) {
                alert('Failed to export PDF.')
              }
            }}
            className="btn-secondary gap-2" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Download size={13} /> Export PDF
          </button>
        </div>
      </div>

      {/* ── Hero card ── */}
      <div className="card" style={{
        padding: '20px 24px', marginBottom: 20,
        borderLeft: `4px solid ${sevColor}`,
        display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap',
      }}>
        <ScoreRing score={score} severity={inc.severity} />
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)' }}>{inc.case_number}</span>
            <RiskBadge band={inc.severity} />
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5, maxWidth: 600 }}>
            {inc.summary}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          {[
            { icon: User,     label: 'Subject',  value: inc.user_id },
            { icon: UserCheck,label: 'Assigned', value: inc.assigned_to || 'SOC Analyst' },
            { icon: Calendar, label: 'Opened',   value: formatDate(inc.created_at) },
            { icon: Clock,    label: 'Updated',  value: inc.updated_at ? formatDate(inc.updated_at) : '—' },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} style={{ minWidth: 90 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
                <Icon size={11} style={{ color: '#9ca3af' }} />
                <span style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</span>
              </div>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{value}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Main grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* ── Left: executive summary + actions ── */}
        <div className="lg:col-span-1 space-y-4">

          {execSummary && (
            <div className="card p-5">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <FileText size={14} style={{ color: sevColor }} />
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  Executive Summary
                </h3>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
                {execSummary}
              </p>
            </div>
          )}

          <div className="card p-5">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Case Details</h3>
            <div className="space-y-3">
              {[
                { icon: Tag,      label: 'Case Number', value: inc.case_number },
                { icon: User,     label: 'Subject',     value: inc.user_id },
                { icon: Shield,   label: 'Severity',    value: inc.severity },
                { icon: Activity, label: 'Risk Score',  value: `${score} / 100` },
                { icon: UserCheck,label: 'Assigned To', value: inc.assigned_to || 'SOC Analyst' },
                { icon: Calendar, label: 'Opened',      value: formatDate(inc.created_at) },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border, #f3f4f6)' }}>
                  <Icon size={13} style={{ color: '#9ca3af', flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: 10, color: '#9ca3af', margin: 0, textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}>{label}</p>
                    <p style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 600, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Status change */}
          {nextStatuses.length > 0 && (
            <div className="card p-5">
              <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">Advance Status</h3>
              <div className="space-y-2">
                {nextStatuses.map(s => (
                  <button key={s} onClick={() => updateStatus(s)} disabled={statusLoading}
                    className="btn-secondary w-full" style={{ justifyContent: 'center', textTransform: 'capitalize' }}>
                    Mark as {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Right: SHAP + notes ── */}
        <div className="lg:col-span-2 space-y-4">

          {explain?.top_features?.length > 0 && (
            <div className="card p-5">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <Activity size={14} style={{ color: sevColor }} />
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  Behavioural Risk Indicators: SHAP Analysis
                </h3>
              </div>
              <SHAPChart features={explain.top_features} />
            </div>
          )}

          <div className="card p-5">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <FileText size={14} style={{ color: '#6366f1' }} />
              <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                Investigation Notes
              </h3>
              <span style={{
                marginLeft: 'auto', fontSize: 10, fontWeight: 700,
                background: '#ede9fe', color: '#6d28d9', borderRadius: 99, padding: '2px 8px',
              }}>{notes.length}</span>
            </div>

            <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 16, paddingRight: 4 }}>
              {notes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 0', color: '#9ca3af' }}>
                  <FileText size={28} style={{ margin: '0 auto 8px', opacity: 0.3 }} />
                  <p style={{ fontSize: 13, margin: 0 }}>No notes yet. Add your first investigation note below.</p>
                </div>
              ) : notes.map((n, i) => (
                <NoteBubble key={i} note={n} isNew={i === notes.length - 1 && n.author === 'You'} />
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <textarea
                className="input"
                placeholder="Add an investigation note..."
                value={note}
                rows={2}
                onChange={e => setNote(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), addNote())}
                style={{ flex: 1, resize: 'none', lineHeight: 1.5, fontSize: 13 }}
              />
              <button onClick={addNote} className="btn-primary" style={{ padding: '10px 14px', alignSelf: 'stretch' }}>
                <Send size={14} />
              </button>
            </div>
            <p style={{ fontSize: 10, color: '#9ca3af', marginTop: 6 }}>Press Enter to submit · Shift+Enter for new line</p>
          </div>

        </div>
      </div>
    </AppLayout>
  )
}
