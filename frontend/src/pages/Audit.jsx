import { useState, useEffect, useCallback } from 'react'
import { Download, Filter, Shield, Clock, Hash, User, RefreshCw, Search, Copy, Check, Link, AlertTriangle, UserCheck } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'
import { formatDate } from '../utils/format'

const ACTION_META = {
  EVENT_PIPELINE_PROCESSED:              { label: 'Pipeline Processed',      color: '#4f46e5', bg: '#eef2ff', border: '#c7d2fe' },
  AGENT_EVENT:                           { label: 'Agent Event',             color: '#0891b2', bg: '#ecfeff', border: '#a5f3fc' },
  USER_LOGIN:                            { label: 'User Login',              color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  USER_LOGOUT:                           { label: 'User Logout',             color: '#65a30d', bg: '#f7fee7', border: '#d9f99d' },
  ALERT_CREATED:                         { label: 'Alert Created',           color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  INCIDENT_CREATED:                      { label: 'Incident Created',        color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  INCIDENT_UPDATED:                      { label: 'Incident Updated',        color: '#9333ea', bg: '#faf5ff', border: '#e9d5ff' },
  SUSPENSION_AUTO:                       { label: 'Auto Suspension',         color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  FEEDBACK_SUBMITTED:                    { label: 'Feedback Submitted',      color: '#0284c7', bg: '#f0f9ff', border: '#bae6fd' },
  TOTP_ENABLED:                          { label: 'TOTP Enabled',            color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  TOTP_RESET_VIA_SECURITY_QUESTIONS:     { label: 'TOTP Reset',              color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  TOTP_RESET_FAILED_BAD_PASSWORD:        { label: 'TOTP Reset Failed',       color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  TOTP_RESET_FAILED_BAD_ANSWERS:         { label: 'TOTP Reset Failed',       color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  SECURITY_QUESTIONS_SET:                { label: 'Security Questions Set',  color: '#0891b2', bg: '#ecfeff', border: '#a5f3fc' },
  SECURITY_CHALLENGE_QUESTIONS_PASSED:   { label: 'Challenge: Questions ✓',  color: '#0891b2', bg: '#ecfeff', border: '#a5f3fc' },
  SECURITY_CHALLENGE_TOTP_PASSED:        { label: 'Challenge: TOTP ✓',       color: '#0891b2', bg: '#ecfeff', border: '#a5f3fc' },
  SECURITY_CHALLENGE_TOTP_FAILED:        { label: 'Challenge: TOTP ✗',       color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  SECURITY_CHALLENGE_PASSED:             { label: 'Challenge Complete ✓',    color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  SECURITY_CHALLENGE_FAILED:             { label: 'Challenge: Questions ✗',  color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
}

const BAND_META = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  SUCCESS:  { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}

const DATE_RANGES = [
  { label: '24h',  hours: 24 },
  { label: '7d',   hours: 24 * 7 },
  { label: '30d',  hours: 24 * 30 },
  { label: 'All',  hours: null },
]

function userRiskColor(u) {
  if (u.hasCritical) return { bg: '#dc2626', text: '#fff', dot: '#fca5a5' }
  if (u.hasHigh)     return { bg: '#ea580c', text: '#fff', dot: '#fdba74' }
  if (u.hasMedium)   return { bg: '#ca8a04', text: '#fff', dot: '#fde047' }
  return               { bg: '#e5e7eb', text: '#6b7280', dot: null }
}

function ActionBadge({ action }) {
  const meta = ACTION_META[action]
  if (!meta) return (
    <span style={{ fontSize: 10, fontWeight: 600, color: '#666', background: '#f8f8f8', border: '1px solid #ebebeb', borderRadius: 99, padding: '2px 8px' }}>
      {action?.replace(/_/g, ' ') || '—'}
    </span>
  )
  return (
    <span style={{ fontSize: 10, fontWeight: 700, color: meta.color, background: meta.bg, border: `1px solid ${meta.border}`, borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap' }}>
      {meta.label}
    </span>
  )
}

function OutcomeBadge({ outcome }) {
  const band = (outcome || 'SUCCESS').toUpperCase()
  const m = BAND_META[band] || BAND_META.SUCCESS
  return (
    <span style={{ fontSize: 10, fontWeight: 700, color: m.color, background: m.bg, border: `1px solid ${m.border}`, borderRadius: 99, padding: '2px 8px' }}>
      {band}
    </span>
  )
}

function RiskScoreCell({ score }) {
  if (!score || score === 0) return <span style={{ color: '#ccc', fontSize: 12 }}>—</span>
  const color = score >= 75 ? '#dc2626' : score >= 60 ? '#ea580c' : score >= 40 ? '#ca8a04' : '#16a34a'
  return <span style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color }}>{Math.round(score)}</span>
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text || '').then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <button onClick={copy} title="Copy" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px 4px', color: copied ? '#16a34a' : '#aaa', display: 'inline-flex', alignItems: 'center' }}>
      {copied ? <Check size={11} /> : <Copy size={11} />}
    </button>
  )
}

function timeAgo(ts) {
  if (!ts) return null
  const diff = Date.now() - new Date(ts).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1)   return 'just now'
  if (m < 60)  return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24)  return `${h}h ago`
  const d = Math.floor(h / 24)
  return `${d}d ago`
}

export default function Audit() {
  const [logs, setLogs]                 = useState([])
  const [loading, setLoading]           = useState(true)
  const [selectedUser, setSelectedUser] = useState(null)
  const [filterAction, setFilterAction] = useState('')
  const [dateRange, setDateRange]       = useState('All')
  const [userSearch, setUserSearch]     = useState('')
  const [expanded, setExpanded]         = useState(null)
  const [category, setCategory]         = useState('all')   // 'all' | 'human' | 'system'
  const [chainStatus, setChainStatus]   = useState(null)    // null | {valid, checked, first_broken_id, message}
  const [chainLoading, setChainLoading] = useState(false)

  const fetchLogs = useCallback(() => {
    setLoading(true)
    const params = category !== 'all' ? `?limit=500&category=${category}` : '?limit=500'
    api.get(`/audit${params}`)
      .then(r => setLogs(Array.isArray(r.data) ? r.data : []))
      .catch(() => setLogs([]))
      .finally(() => setLoading(false))
  }, [category])

  const verifyChain = () => {
    setChainLoading(true)
    api.get('/audit/verify-chain?limit=500')
      .then(r => setChainStatus(r.data))
      .catch(() => setChainStatus({ valid: false, message: 'Verification failed.' }))
      .finally(() => setChainLoading(false))
  }

  useEffect(() => { fetchLogs() }, [fetchLogs])

  // Build per-user summary
  const userSummary = Object.values(
    logs.reduce((acc, l) => {
      const u = l.actor || 'unknown'
      if (!acc[u]) acc[u] = { actor: u, count: 0, lastSeen: null, hasCritical: false, hasHigh: false, hasMedium: false }
      acc[u].count++
      if (!acc[u].lastSeen || l.timestamp > acc[u].lastSeen) acc[u].lastSeen = l.timestamp
      const band = (l.outcome || '').toUpperCase()
      if (band === 'CRITICAL') acc[u].hasCritical = true
      if (band === 'HIGH')     acc[u].hasHigh = true
      if (band === 'MEDIUM')   acc[u].hasMedium = true
      return acc
    }, {})
  ).sort((a, b) => b.count - a.count)

  const filteredUsers = userSearch.trim()
    ? userSummary.filter(u => u.actor.toLowerCase().includes(userSearch.toLowerCase()))
    : userSummary

  const uniqueActions = [...new Set(logs.map(l => l.action).filter(Boolean))].sort()

  const rangeHours = DATE_RANGES.find(r => r.label === dateRange)?.hours
  const rangeCutoff = rangeHours ? new Date(Date.now() - rangeHours * 3600000) : null

  const filtered = logs.filter(l => {
    if (selectedUser && l.actor !== selectedUser) return false
    if (filterAction && l.action !== filterAction) return false
    if (rangeCutoff && l.timestamp && new Date(l.timestamp) < rangeCutoff) return false
    return true
  })

  const criticalCount = filtered.filter(l => ['CRITICAL','HIGH'].includes((l.outcome||'').toUpperCase())).length
  const todayCount    = filtered.filter(l => l.timestamp?.startsWith(new Date().toISOString().slice(0,10))).length

  return (
    <AppLayout title="Audit Trail" subtitle="Tamper-resistant forensic compliance log" onRefresh={fetchLogs} loading={loading} fullHeight>

      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', height: '100%', minHeight: 0 }}>

        {/* ── Left: User list panel ──────────────────────────────────────────── */}
        <div style={{ width: 230, flexShrink: 0, height: '100%', background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, boxShadow: '0 1px 3px rgba(0,0,0,.04)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>

          {/* Panel header */}
          <div style={{ padding: '10px 12px', borderBottom: '1px solid #ebebeb', background: '#fafafa', flexShrink: 0 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '.06em', margin: '0 0 8px 0' }}>Users ({userSummary.length})</p>
            {/* Search */}
            <div style={{ position: 'relative' }}>
              <Search size={11} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: '#bbb' }} />
              <input
                style={{ width: '100%', border: '1px solid #ebebeb', borderRadius: 7, padding: '5px 8px 5px 24px', fontSize: 11, outline: 'none', background: '#fff', boxSizing: 'border-box' }}
                placeholder="Search users..."
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
              />
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {/* All users row */}
            <button
              onClick={() => { setSelectedUser(null); setFilterAction(''); setExpanded(null) }}
              style={{ width: '100%', textAlign: 'left', padding: '10px 12px', background: !selectedUser ? '#eef2ff' : 'transparent', border: 'none', borderBottom: '1px solid #f5f5f5', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', transition: 'background .1s' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: !selectedUser ? '#4f46e5' : '#e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Shield size={12} style={{ color: !selectedUser ? '#fff' : '#9ca3af' }} />
                </div>
                <span style={{ fontSize: 12, fontWeight: 600, color: !selectedUser ? '#4f46e5' : '#374151' }}>All Users</span>
              </div>
              <span style={{ fontSize: 10, fontWeight: 700, color: !selectedUser ? '#4f46e5' : '#9ca3af', background: !selectedUser ? '#c7d2fe' : '#f3f4f6', borderRadius: 99, padding: '1px 7px' }}>{logs.length}</span>
            </button>

            {/* Per-user rows */}
            {loading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="shimmer" style={{ height: 52, margin: '4px 8px', borderRadius: 8 }} />
              ))
            ) : filteredUsers.length === 0 ? (
              <p style={{ fontSize: 11, color: '#bbb', textAlign: 'center', padding: '20px 12px' }}>No users found</p>
            ) : (
              filteredUsers.map(u => {
                const initials = u.actor.split('@')[0].slice(0, 2).toUpperCase()
                const isSelected = selectedUser === u.actor
                const rc = userRiskColor(u)
                return (
                  <button
                    key={u.actor}
                    onClick={() => { setSelectedUser(u.actor); setFilterAction(''); setExpanded(null) }}
                    style={{ width: '100%', textAlign: 'left', padding: '9px 12px', background: isSelected ? '#eef2ff' : 'transparent', border: 'none', borderBottom: '1px solid #f5f5f5', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', transition: 'background .1s' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {/* Color-coded avatar */}
                      <div style={{ width: 28, height: 28, borderRadius: 8, flexShrink: 0, background: isSelected ? '#4f46e5' : rc.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <span style={{ fontSize: 9, fontWeight: 800, color: isSelected ? '#fff' : rc.text }}>{initials}</span>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <p style={{ fontSize: 11, fontWeight: 600, color: isSelected ? '#4f46e5' : '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', margin: 0, maxWidth: 115 }}>
                          {u.actor.split('@')[0]}
                        </p>
                        {/* Last seen */}
                        <p style={{ fontSize: 9, color: '#9ca3af', margin: 0 }}>{timeAgo(u.lastSeen)}</p>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, flexShrink: 0 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: isSelected ? '#4f46e5' : '#9ca3af', background: isSelected ? '#c7d2fe' : '#f3f4f6', borderRadius: 99, padding: '1px 7px' }}>{u.count}</span>
                      {u.hasCritical && <span style={{ fontSize: 8, fontWeight: 700, color: '#dc2626', background: '#fef2f2', borderRadius: 99, padding: '1px 5px' }}>CRITICAL</span>}
                      {!u.hasCritical && u.hasHigh && <span style={{ fontSize: 8, fontWeight: 700, color: '#ea580c', background: '#fff7ed', borderRadius: 99, padding: '1px 5px' }}>HIGH</span>}
                      {!u.hasCritical && !u.hasHigh && u.hasMedium && <span style={{ fontSize: 8, fontWeight: 700, color: '#ca8a04', background: '#fefce8', borderRadius: 99, padding: '1px 5px' }}>MED</span>}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* ── Right: Audit log panel ─────────────────────────────────────────── */}
        <div style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>

          {/* ── Row 1: Context bar — who + stats + chain ── */}
          <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 12, padding: '10px 16px', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 16, boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>

            {/* User context */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <div style={{ width: 30, height: 30, borderRadius: 9, background: '#4f46e5', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                {selectedUser ? <User size={14} style={{ color: '#fff' }} /> : <Shield size={14} style={{ color: '#fff' }} />}
              </div>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: 13, fontWeight: 700, color: '#111', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {selectedUser || 'All Users'}
                </p>
                <p style={{ fontSize: 10, color: '#9ca3af', margin: 0 }}>
                  {filtered.length} record{filtered.length !== 1 ? 's' : ''}
                  {(selectedUser || filterAction || dateRange !== 'All' || category !== 'all') ? ` · filtered from ${logs.length}` : ''}
                </p>
              </div>
            </div>

            {/* Divider */}
            <div style={{ width: 1, height: 28, background: '#ebebeb', flexShrink: 0 }} />

            {/* Inline stats */}
            {[
              { label: 'Today',         value: todayCount,    color: '#16a34a' },
              { label: 'High/Critical', value: criticalCount, color: '#dc2626' },
            ].map(s => (
              <div key={s.label} style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                <span style={{ fontSize: 18, fontWeight: 800, color: s.color, fontFamily: 'monospace', lineHeight: 1 }}>{s.value}</span>
                <span style={{ fontSize: 10, fontWeight: 600, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.05em' }}>{s.label}</span>
              </div>
            ))}

            <div style={{ flex: 1 }} />

            {/* Chain verify button — right-aligned */}
            <button onClick={verifyChain} disabled={chainLoading}
              title="Re-compute every record's SHA-256 to detect tampering"
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, padding: '6px 12px', borderRadius: 8, border: `1px solid ${chainStatus == null ? '#ebebeb' : chainStatus.valid ? '#bbf7d0' : '#fecaca'}`, cursor: chainLoading ? 'not-allowed' : 'pointer', background: chainStatus == null ? '#fafafa' : chainStatus.valid ? '#f0fdf4' : '#fef2f2', color: chainStatus == null ? '#888' : chainStatus.valid ? '#16a34a' : '#dc2626', whiteSpace: 'nowrap', flexShrink: 0 }}>
              <Link size={11} />
              {chainLoading ? 'Verifying…' : chainStatus == null ? 'Verify Chain' : chainStatus.valid ? `✓ Chain OK (${chainStatus.checked})` : `✗ Broken at #${chainStatus.first_broken_id}`}
            </button>

            {/* Export PDF */}
            <button
              onClick={async () => {
                try {
                  const catParam = category !== 'all' ? `&category=${category}` : ''
                  const res = await api.get(`/audit/export?format=pdf${catParam}`, { responseType: 'blob' })
                  const url = URL.createObjectURL(res.data)
                  const a = document.createElement('a'); a.href = url; a.download = 'BTI_Audit.pdf'; a.click()
                  URL.revokeObjectURL(url)
                } catch { alert('Failed to export PDF.') }
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, padding: '6px 12px', borderRadius: 8, border: '1px solid #ebebeb', background: '#fff', color: '#555', cursor: 'pointer', flexShrink: 0 }}
            >
              <Download size={12} /> Export PDF
            </button>

            {/* Refresh */}
            <button onClick={fetchLogs}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: 8, border: '1px solid #ebebeb', background: '#fff', color: '#888', cursor: 'pointer', flexShrink: 0 }}>
              <RefreshCw size={13} />
            </button>
          </div>

          {/* ── Row 2: Filter bar ── */}
          <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 12, padding: '8px 14px', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 1px 3px rgba(0,0,0,.04)', flexWrap: 'wrap' }}>

            {/* Category tabs */}
            <div style={{ display: 'flex', gap: 2, background: '#f3f4f6', borderRadius: 8, padding: '3px' }}>
              {[
                { key: 'all',    label: 'All' },
                { key: 'human',  label: 'Human Actions' },
                { key: 'system', label: 'System Events' },
              ].map(c => (
                <button key={c.key} onClick={() => { setCategory(c.key); setExpanded(null) }}
                  style={{ fontSize: 11, fontWeight: 600, padding: '4px 11px', borderRadius: 6, border: 'none', cursor: 'pointer', background: category === c.key ? '#fff' : 'transparent', color: category === c.key ? '#4f46e5' : '#6b7280', boxShadow: category === c.key ? '0 1px 3px rgba(0,0,0,.1)' : 'none', transition: 'all .12s' }}>
                  {c.label}
                </button>
              ))}
            </div>

            {/* Separator */}
            <div style={{ width: 1, height: 20, background: '#ebebeb' }} />

            {/* Date range tabs */}
            <div style={{ display: 'flex', gap: 2, background: '#f3f4f6', borderRadius: 8, padding: '3px' }}>
              {DATE_RANGES.map(r => (
                <button key={r.label} onClick={() => setDateRange(r.label)}
                  style={{ fontSize: 11, fontWeight: 600, padding: '4px 11px', borderRadius: 6, border: 'none', cursor: 'pointer', background: dateRange === r.label ? '#fff' : 'transparent', color: dateRange === r.label ? '#4f46e5' : '#6b7280', boxShadow: dateRange === r.label ? '0 1px 3px rgba(0,0,0,.1)' : 'none', transition: 'all .12s' }}>
                  {r.label}
                </button>
              ))}
            </div>

            {/* Separator */}
            <div style={{ width: 1, height: 20, background: '#ebebeb' }} />

            {/* Action filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 140 }}>
              <Filter size={11} style={{ color: '#bbb', flexShrink: 0 }} />
              <select
                style={{ border: 'none', borderRadius: 6, padding: '4px 6px', fontSize: 11, outline: 'none', background: 'transparent', color: filterAction ? '#111' : '#aaa', flex: 1, minWidth: 0 }}
                value={filterAction}
                onChange={e => setFilterAction(e.target.value)}
              >
                <option value="">All Action Types</option>
                {uniqueActions.map(a => (
                  <option key={a} value={a} style={{ color: '#111' }}>{ACTION_META[a]?.label || a.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>

            {/* Clear filters */}
            {(filterAction || dateRange !== 'All' || category !== 'all') && (
              <button onClick={() => { setFilterAction(''); setDateRange('All'); setCategory('all') }}
                style={{ fontSize: 11, fontWeight: 600, color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                × Clear
              </button>
            )}
          </div>

          {/* Table */}
          <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>

            {/* Table header */}
            <div style={{ display: 'grid', gridTemplateColumns: '44px minmax(0,1fr) 160px 100px 72px 72px 130px', padding: '9px 16px', borderBottom: '2px solid #ebebeb', background: '#f8fafc', flexShrink: 0 }}>
              {['#', 'Actor', 'Action', 'Entity', 'Risk', 'Outcome', 'Timestamp'].map(h => (
                <span key={h} style={{ fontSize: 10, fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.08em' }}>{h}</span>
              ))}
            </div>

            {loading ? (
              <div style={{ padding: 16 }}>
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="shimmer" style={{ height: 40, borderRadius: 8, marginBottom: 6 }} />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: '48px 24px', textAlign: 'center', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <Shield size={28} style={{ color: '#ccc', marginBottom: 12 }} />
                <p style={{ fontSize: 13, fontWeight: 600, color: '#888', marginBottom: 4 }}>
                  {logs.length === 0 ? 'No audit records found' : 'No records match the selected filters'}
                </p>
                <p style={{ fontSize: 12, color: '#bbb' }}>
                  {logs.length === 0 ? 'Records appear here after pipeline events are processed.' : 'Try a different date range, user, or action.'}
                </p>
              </div>
            ) : (
              <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
                {filtered.map((log, i) => (
                  <div key={log.id || i}>
                    <div
                      onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                      style={{ display: 'grid', gridTemplateColumns: '44px minmax(0,1fr) 160px 100px 72px 72px 130px', padding: '10px 16px', borderBottom: '1px solid #f5f5f5', cursor: 'pointer', background: expanded === log.id ? '#f8fafc' : 'transparent', transition: 'background .12s', alignItems: 'center' }}
                    >
                      <span style={{ fontSize: 11, color: '#ccc', fontFamily: 'monospace' }}>#{log.id}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <div style={{ width: 24, height: 24, borderRadius: 7, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <User size={11} style={{ color: '#4f46e5' }} />
                        </div>
                        <span style={{ fontSize: 12, fontWeight: 600, color: '#111', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{log.actor}</span>
                      </div>
                      <ActionBadge action={log.action} />
                      <span style={{ fontSize: 11, color: '#888', background: '#f5f5f5', borderRadius: 6, padding: '2px 7px', fontFamily: 'monospace', width: 'fit-content' }}>
                        {log.entity_type || '—'}
                      </span>
                      <RiskScoreCell score={log.risk_score} />
                      <OutcomeBadge outcome={log.outcome} />
                      <span style={{ fontSize: 11, color: '#999', whiteSpace: 'nowrap' }}>{formatDate(log.timestamp)}</span>
                    </div>

                    {/* Expanded detail */}
                    {expanded === log.id && (
                      <div style={{ padding: '12px 16px 14px 68px', background: '#fafafa', borderBottom: '1px solid #ebebeb', display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {/* Before → After state change (only shown when present) */}
                        {(log.before_value || log.after_value) && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '8px 14px' }}>
                            <AlertTriangle size={12} style={{ color: '#b45309', flexShrink: 0 }} />
                            <span style={{ fontSize: 10, fontWeight: 700, color: '#b45309', textTransform: 'uppercase', letterSpacing: '.06em', flexShrink: 0 }}>State Change</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#dc2626', background: '#fef2f2', borderRadius: 5, padding: '2px 8px' }}>
                                {JSON.stringify(log.before_value || {})}
                              </span>
                              <span style={{ fontSize: 12, color: '#aaa' }}>→</span>
                              <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#16a34a', background: '#f0fdf4', borderRadius: 5, padding: '2px 8px' }}>
                                {JSON.stringify(log.after_value || {})}
                              </span>
                            </div>
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
                          <div>
                            <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Resource</p>
                            <p style={{ fontSize: 12, color: '#444', fontFamily: 'monospace' }}>{log.resource || '—'}</p>
                          </div>
                          <div>
                            <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Entity ID</p>
                            <p style={{ fontSize: 12, color: '#444', fontFamily: 'monospace' }}>{log.entity_id || '—'}</p>
                          </div>
                          <div>
                            <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Category</p>
                            <span style={{ fontSize: 11, fontWeight: 700, color: log.category === 'human' ? '#4f46e5' : '#6b7280', background: log.category === 'human' ? '#eef2ff' : '#f3f4f6', borderRadius: 99, padding: '2px 9px' }}>
                              {log.category === 'human' ? '👤 Human Action' : '⚙ System Event'}
                            </span>
                          </div>
                          <div style={{ flex: 1, minWidth: 200 }}>
                            <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Details</p>
                            <p style={{ fontSize: 11, color: '#666', lineHeight: 1.6, wordBreak: 'break-all' }}>{log.details || '—'}</p>
                          </div>
                          <div>
                            <p style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
                              SHA-256 <CopyButton text={log.hash} />
                            </p>
                            <p style={{ fontSize: 10, color: '#aaa', fontFamily: 'monospace', wordBreak: 'break-all', maxWidth: 260 }}>{log.hash || '—'}</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {!loading && filtered.length > 0 && (
              <div style={{ padding: '6px 16px', borderTop: '1px solid #f0f0f0', background: '#f8fafc', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 10, color: '#bbb' }}>
                  Showing <b style={{ color: '#555' }}>{filtered.length}</b> of <b style={{ color: '#555' }}>{logs.length}</b> records · click any row to expand
                </span>
                <span style={{ fontSize: 10, color: '#bbb' }}>SHA-256 chain: {chainStatus == null ? 'not verified' : chainStatus.valid ? '✓ intact' : '✗ broken'}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
