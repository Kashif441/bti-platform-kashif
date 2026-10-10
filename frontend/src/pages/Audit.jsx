import { useState, useEffect, useCallback } from 'react'
import { Download, Filter, Shield, Clock, Hash, User, RefreshCw } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'
import { formatDate } from '../utils/format'

const ACTION_META = {
  EVENT_PIPELINE_PROCESSED:  { label: 'Pipeline Processed',   color: '#4f46e5', bg: '#eef2ff', border: '#c7d2fe' },
  AGENT_EVENT:               { label: 'Agent Event',          color: '#0891b2', bg: '#ecfeff', border: '#a5f3fc' },
  USER_LOGIN:                { label: 'User Login',           color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  USER_LOGOUT:               { label: 'User Logout',          color: '#65a30d', bg: '#f7fee7', border: '#d9f99d' },
  ALERT_CREATED:             { label: 'Alert Created',        color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  INCIDENT_CREATED:          { label: 'Incident Created',     color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  INCIDENT_UPDATED:          { label: 'Incident Updated',     color: '#9333ea', bg: '#faf5ff', border: '#e9d5ff' },
  SUSPENSION_AUTO:           { label: 'Auto Suspension',      color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  FEEDBACK_SUBMITTED:        { label: 'Feedback Submitted',   color: '#0284c7', bg: '#f0f9ff', border: '#bae6fd' },
}

const BAND_META = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  SUCCESS:  { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}

function ActionBadge({ action }) {
  const meta = ACTION_META[action]
  if (!meta) {
    return (
      <span style={{
        fontSize: 10, fontWeight: 600, color: '#666',
        background: '#f8f8f8', border: '1px solid #ebebeb',
        borderRadius: 99, padding: '2px 8px',
      }}>{action?.replace(/_/g, ' ') || '—'}</span>
    )
  }
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, color: meta.color,
      background: meta.bg, border: `1px solid ${meta.border}`,
      borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap',
    }}>{meta.label}</span>
  )
}

function OutcomeBadge({ outcome }) {
  const band = (outcome || 'SUCCESS').toUpperCase()
  const m = BAND_META[band] || BAND_META.SUCCESS
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, color: m.color,
      background: m.bg, border: `1px solid ${m.border}`,
      borderRadius: 99, padding: '2px 8px',
    }}>{band}</span>
  )
}

function HashCell({ hash }) {
  const short = hash ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : '—'
  return (
    <span title={hash} style={{
      fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
      color: '#aaa', letterSpacing: '.03em', cursor: 'default',
    }}>{short}</span>
  )
}

function RiskScoreCell({ score }) {
  if (!score || score === 0) return <span style={{ color: '#ccc', fontSize: 12 }}>—</span>
  const color = score >= 75 ? '#dc2626' : score >= 60 ? '#ea580c' : score >= 40 ? '#ca8a04' : '#16a34a'
  return (
    <span style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color }}>{Math.round(score)}</span>
  )
}

export default function Audit() {
  const [logs, setLogs]       = useState([])
  const [loading, setLoading] = useState(true)
  const [actor, setActor]     = useState('')
  const [entityType, setEntityType] = useState('')
  const [expanded, setExpanded] = useState(null)

  const fetchLogs = useCallback(() => {
    const params = new URLSearchParams()
    if (actor.trim())      params.append('actor', actor.trim())
    if (entityType.trim()) params.append('entity_type', entityType.trim())
    params.append('limit', '200')
    setLoading(true)
    api.get(`/audit?${params}`)
      .then(r => setLogs(Array.isArray(r.data) ? r.data : []))
      .catch(() => setLogs([]))
      .finally(() => setLoading(false))
  }, [actor, entityType])

  useEffect(() => { fetchLogs() }, [])   // initial load only

  const uniqueActors     = [...new Set(logs.map(l => l.actor).filter(Boolean))]
  const uniqueActions    = [...new Set(logs.map(l => l.action).filter(Boolean))]
  const criticalCount    = logs.filter(l => ['CRITICAL','HIGH'].includes((l.outcome||'').toUpperCase())).length
  const todayCount       = logs.filter(l => l.timestamp?.startsWith(new Date().toISOString().slice(0,10))).length

  return (
    <AppLayout title="Audit Trail" subtitle="Tamper-resistant forensic compliance log" onRefresh={fetchLogs} loading={loading}>

      {/* Stats bar */}
      {!loading && (
        <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
          {[
            { icon: <Shield size={14}/>,   label: 'Total Records',   value: logs.length,    color: '#4f46e5' },
            { icon: <User size={14}/>,     label: 'Unique Actors',   value: uniqueActors.length, color: '#0891b2' },
            { icon: <Clock size={14}/>,    label: 'Today',           value: todayCount,     color: '#16a34a' },
            { icon: <Hash size={14}/>,     label: 'High/Critical',   value: criticalCount,  color: '#dc2626' },
          ].map(s => (
            <div key={s.label} style={{
              background: '#fff', border: '1px solid #ebebeb', borderRadius: 12,
              padding: '12px 18px', flex: '1 1 140px', minWidth: 0,
              boxShadow: '0 1px 3px rgba(0,0,0,.04)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color: s.color }}>
                {s.icon}
                <span style={{ fontSize: 10, fontWeight: 600, color: '#aaa', textTransform: 'uppercase', letterSpacing: '.06em' }}>{s.label}</span>
              </div>
              <p style={{ fontSize: 22, fontWeight: 800, color: s.color, fontFamily: 'monospace', lineHeight: 1 }}>{s.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div style={{
        background: '#fff', border: '1px solid #ebebeb', borderRadius: 12,
        padding: '12px 16px', marginBottom: 16,
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        boxShadow: '0 1px 3px rgba(0,0,0,.04)',
      }}>
        <Filter size={13} style={{ color: '#aaa', flexShrink: 0 }} />
        <input
          style={{ border: '1px solid #ebebeb', borderRadius: 8, padding: '6px 10px', fontSize: 12, outline: 'none', width: 160 }}
          placeholder="Filter by actor..."
          value={actor}
          onChange={e => setActor(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && fetchLogs()}
        />
        <input
          style={{ border: '1px solid #ebebeb', borderRadius: 8, padding: '6px 10px', fontSize: 12, outline: 'none', width: 160 }}
          placeholder="Entity type..."
          value={entityType}
          onChange={e => setEntityType(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && fetchLogs()}
        />
        <button onClick={fetchLogs} className="btn-secondary gap-1" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <RefreshCw size={12} /> Apply
        </button>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button
            onClick={async () => {
              try {
                const res = await api.get('/audit/export?format=csv', { responseType: 'blob' })
                const url = URL.createObjectURL(res.data)
                const a = document.createElement('a'); a.href = url; a.download = 'BTI_Audit.csv'; a.click()
                URL.revokeObjectURL(url)
              } catch { alert('Failed to export CSV.') }
            }}
            className="btn-secondary gap-1"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Download size={12} /> CSV
          </button>
          <button
            onClick={async () => {
              try {
                const res = await api.get('/audit/export?format=pdf', { responseType: 'blob' })
                const url = URL.createObjectURL(res.data)
                const a = document.createElement('a'); a.href = url; a.download = 'BTI_Audit.pdf'; a.click()
                URL.revokeObjectURL(url)
              } catch { alert('Failed to export PDF.') }
            }}
            className="btn-secondary gap-1"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Download size={12} /> PDF
          </button>
        </div>
      </div>

      {/* Table */}
      <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>

        {/* Header */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '48px 1fr 160px 110px 100px 70px 130px 90px',
          padding: '10px 16px',
          borderBottom: '1px solid #ebebeb',
          background: '#fafafa',
        }}>
          {['#', 'Actor', 'Action', 'Entity', 'Risk Score', 'Outcome', 'Timestamp', 'Hash'].map(h => (
            <span key={h} style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', letterSpacing: '.06em' }}>{h}</span>
          ))}
        </div>

        {loading ? (
          <div style={{ padding: 16 }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="shimmer" style={{ height: 40, borderRadius: 8, marginBottom: 6 }} />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div style={{ padding: '48px 24px', textAlign: 'center' }}>
            <Shield size={28} style={{ color: '#ccc', margin: '0 auto 12px' }} />
            <p style={{ fontSize: 13, fontWeight: 600, color: '#888', marginBottom: 4 }}>No audit records found</p>
            <p style={{ fontSize: 12, color: '#bbb' }}>Records appear here after pipeline events are processed.</p>
          </div>
        ) : (
          <div style={{ maxHeight: 'calc(100vh - 380px)', overflowY: 'auto' }}>
            {logs.map((log, i) => (
              <div key={log.id || i}>
                <div
                  onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '48px 1fr 160px 110px 100px 70px 130px 90px',
                    padding: '10px 16px',
                    borderBottom: '1px solid #f5f5f5',
                    cursor: 'pointer',
                    background: expanded === log.id ? '#fafafa' : 'transparent',
                    transition: 'background .12s',
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: 11, color: '#ccc', fontFamily: 'monospace' }}>#{log.id}</span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <div style={{
                      width: 26, height: 26, borderRadius: 8,
                      background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      <User size={12} style={{ color: '#4f46e5' }} />
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#111', fontFamily: 'monospace', truncate: true, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{log.actor}</span>
                  </div>

                  <ActionBadge action={log.action} />

                  <span style={{ fontSize: 11, color: '#888', background: '#f5f5f5', borderRadius: 6, padding: '2px 7px', fontFamily: 'monospace', width: 'fit-content' }}>
                    {log.entity_type || '—'}
                  </span>

                  <RiskScoreCell score={log.risk_score} />

                  <OutcomeBadge outcome={log.outcome} />

                  <span style={{ fontSize: 11, color: '#999', whiteSpace: 'nowrap' }}>
                    {formatDate(log.timestamp)}
                  </span>

                  <HashCell hash={log.hash} />
                </div>

                {/* Expanded detail row */}
                {expanded === log.id && (
                  <div style={{
                    padding: '12px 16px 14px 72px',
                    background: '#fafafa',
                    borderBottom: '1px solid #ebebeb',
                    display: 'flex', gap: 32, flexWrap: 'wrap',
                  }}>
                    <div>
                      <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Resource</p>
                      <p style={{ fontSize: 12, color: '#444', fontFamily: 'monospace' }}>{log.resource || '—'}</p>
                    </div>
                    <div>
                      <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Entity ID</p>
                      <p style={{ fontSize: 12, color: '#444', fontFamily: 'monospace' }}>{log.entity_id || '—'}</p>
                    </div>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Details</p>
                      <p style={{ fontSize: 11, color: '#666', lineHeight: 1.6, wordBreak: 'break-all' }}>{log.details || '—'}</p>
                    </div>
                    <div>
                      <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>SHA-256</p>
                      <p style={{ fontSize: 10, color: '#aaa', fontFamily: 'monospace', wordBreak: 'break-all', maxWidth: 260 }}>{log.hash}</p>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Footer count */}
        {!loading && logs.length > 0 && (
          <div style={{ padding: '8px 16px', borderTop: '1px solid #f5f5f5', background: '#fafafa' }}>
            <span style={{ fontSize: 11, color: '#bbb' }}>{logs.length} records · click any row to expand details</span>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
