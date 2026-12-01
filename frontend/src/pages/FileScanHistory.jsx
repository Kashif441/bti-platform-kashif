import { useState, useEffect } from 'react'
import { ScanLine, ShieldAlert, ShieldCheck, ShieldQuestion,
  Clock, MessageSquare, Send, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { Card, Empty } from '../components/ui/Surface'
import api from '../api/client'
import { getUser, hasRole } from '../utils/auth'

const utcDate = (iso) =>
  iso ? new Date(!iso.endsWith('Z') && !iso.match(/[+-]\d{2}:\d{2}$/) ? iso + 'Z' : iso) : null

const DUMMY_SCANS = [
  { id: 1, filename: 'Q4_Financials_FINAL.xlsx', final_risk_tier: 'CRITICAL', is_malicious: false, is_disguised: true,  extension: '.xlsx', real_extension: '.exe', timestamp: '2026-11-30T15:44:00Z', event_type: 'file_copy',   sha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3', vt_checked: true,  vt_malicious: 0,  vt_engines_total: 72, vt_suspicious: 0, vt_threat_name: null,                       user_id: 'jtm0223@company.local',  admin_note: null },
  { id: 2, filename: 'malware_dropper.exe',       final_risk_tier: 'CRITICAL', is_malicious: true,  is_disguised: false, extension: '.exe',  real_extension: null,   timestamp: '2026-11-29T22:14:00Z', event_type: 'file_access', sha256: 'b2c3d4e5f6a7b2c3d4e5f6a7b2c3d4e5f6a7b2c3d4', vt_checked: true,  vt_malicious: 48, vt_engines_total: 72, vt_suspicious: 3, vt_threat_name: 'Trojan.GenericKD.57291024', user_id: 'rkb0871@company.local',  admin_note: 'Quarantined and reported to security team.' },
  { id: 3, filename: 'employee_data_export.csv',  final_risk_tier: 'HIGH',     is_malicious: false, is_disguised: false, extension: '.csv',  real_extension: null,   timestamp: '2026-11-29T17:03:00Z', event_type: 'usb_file_copy', sha256: 'c3d4e5f6a7b8c3d4e5f6a7b8c3d4e5f6a7b8c3d4e5', vt_checked: false, vt_malicious: 0,  vt_engines_total: 0,  vt_suspicious: 0, vt_threat_name: null,                       user_id: 'slp1142@company.local',  admin_note: null },
  { id: 4, filename: 'project_specs.pdf',         final_risk_tier: 'LOW',      is_malicious: false, is_disguised: false, extension: '.pdf',  real_extension: null,   timestamp: '2026-11-28T14:22:00Z', event_type: 'file_access', sha256: 'd4e5f6a7b8c9d4e5f6a7b8c9d4e5f6a7b8c9d4e5f6', vt_checked: true,  vt_malicious: 0,  vt_engines_total: 72, vt_suspicious: 0, vt_threat_name: null,                       user_id: 'analyst@bti.local',     admin_note: null },
]

const TIER_STYLE = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca', bar: '#dc2626' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa', bar: '#ea580c' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047', bar: '#ca8a04' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', bar: '#16a34a' },
  UNKNOWN:  { color: '#64748b', bg: '#f8fafc', border: '#e2e8f0', bar: '#94a3b8' },
}

function ScanCard({ scan, canAddNote, onNoteSubmit }) {
  const [expanded, setExpanded]   = useState(false)
  const [note, setNote]           = useState(scan.admin_note || '')
  const [editing, setEditing]     = useState(false)
  const [saving, setSaving]       = useState(false)

  const tier = scan.final_risk_tier || 'UNKNOWN'
  const sty  = TIER_STYLE[tier] || TIER_STYLE.UNKNOWN

  const VerdictIcon = scan.is_malicious ? ShieldAlert
    : scan.is_disguised ? ShieldQuestion
    : ShieldCheck

  const verdictColor = scan.is_malicious ? 'text-red-400'
    : scan.is_disguised ? 'text-orange-400'
    : 'text-green-400'

  const saveNote = () => {
    setSaving(true)
    api.patch(`/ingestion/file-scans/${scan.id}/note`, { note })
      .then(() => { onNoteSubmit(scan.id, note); setEditing(false) })
      .catch(() => {})
      .finally(() => setSaving(false))
  }

  return (
    <div className="rounded-lg border border-border bg-bg-900 overflow-hidden">
      {/* Header row */}
      <div className="flex gap-0">
        <div className="w-1 shrink-0 rounded-r-sm" style={{ background: sty.bar }} />
        <div className="flex-1 min-w-0 p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <VerdictIcon size={13} className="shrink-0" style={{ color: sty.color }} />
            <span className="text-sm font-semibold text-text-primary truncate flex-1">{scan.filename}</span>
            <span className="text-xs font-bold px-1.5 py-0.5 rounded border"
              style={{ color: sty.color, background: sty.bg, borderColor: sty.border }}>{tier}</span>
            <span className="text-xs text-text-muted flex items-center gap-1 shrink-0">
              <Clock size={10} />
              {scan.timestamp ? utcDate(scan.timestamp)?.toLocaleString() : '—'}
            </span>
          </div>

          {/* Verdict line */}
          <p className="text-xs text-text-secondary mt-1">
            {scan.is_malicious
              ? `Malware detected — ${scan.vt_malicious}/${scan.vt_engines_total} engines flagged${scan.vt_threat_name ? ` · ${scan.vt_threat_name}` : ''}`
              : scan.is_disguised
              ? `Disguised file — claims ${scan.extension} but is actually ${scan.real_extension}`
              : scan.vt_checked
              ? `Clean · VirusTotal confirmed`
              : `Scanned · No VT check`}
          </p>

          {/* Admin note (read-only for non-admin) */}
          {scan.admin_note && !editing && (
            <div className="mt-2 p-2 rounded-md flex gap-2" style={{ background: 'rgba(14,165,233,0.08)', border: '1px solid rgba(14,165,233,0.2)' }}>
              <MessageSquare size={11} className="shrink-0 mt-0.5" style={{ color: '#0ea5e9' }} />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium" style={{ color: '#0ea5e9' }}>Security Team Note</p>
                <p className="text-xs text-text-primary mt-0.5">{scan.admin_note}</p>
                {scan.admin_note_at && (
                  <p className="text-[10px] text-text-muted mt-0.5">
                    {utcDate(scan.admin_note_at)?.toLocaleString()}
                  </p>
                )}
              </div>
              {canAddNote && (
                <button onClick={() => setEditing(true)}
                  className="text-[10px] text-text-muted hover:text-accent-blue underline shrink-0 self-start">
                  Edit
                </button>
              )}
            </div>
          )}

          {/* Admin note editor */}
          {canAddNote && (editing || !scan.admin_note) && (
            <div className="mt-2 space-y-1.5">
              {editing || !scan.admin_note ? (
                <>
                  <textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    onFocus={() => setEditing(true)}
                    placeholder="Add a note for this user about this scan result…"
                    rows={2}
                    className="w-full text-xs bg-bg-800 border border-border rounded-md px-2.5 py-2 text-text-primary placeholder:text-text-muted resize-none focus:outline-none focus:border-accent-blue"
                  />
                  {editing && (
                    <div className="flex gap-2">
                      <button
                        onClick={saveNote}
                        disabled={saving || !note.trim()}
                        className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded text-white disabled:opacity-40 transition-colors"
                        style={{ background: '#0ea5e9' }}
                      >
                        <Send size={10} /> {saving ? 'Saving…' : 'Save Note'}
                      </button>
                      <button
                        onClick={() => { setEditing(false); setNote(scan.admin_note || '') }}
                        className="text-xs px-2.5 py-1.5 rounded bg-bg-700 text-text-muted hover:text-text-primary transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}
        </div>

        {/* Expand toggle */}
        <button
          onClick={() => setExpanded(e => !e)}
          className="px-2.5 border-l border-border bg-bg-800/50 text-text-muted hover:text-text-primary transition-colors"
        >
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div className="border-t border-border px-4 py-3 space-y-1.5 bg-bg-800/30 text-xs">
          <Row label="Extension"    value={scan.extension || '—'} />
          {scan.is_disguised && scan.real_extension && (
            <Row label="Real type"  value={scan.real_extension} highlight="orange" />
          )}
          {scan.vt_checked ? (
            <Row label="VirusTotal"
              value={scan.vt_malicious > 0
                ? `${scan.vt_malicious}/${scan.vt_engines_total} flagged malicious`
                : scan.vt_suspicious > 0
                ? `${scan.vt_suspicious} suspicious`
                : 'Clean (0 detections)'}
              highlight={scan.vt_malicious > 0 ? 'red' : scan.vt_suspicious > 0 ? 'yellow' : 'green'}
            />
          ) : (
            <Row label="VirusTotal" value="Not checked" />
          )}
          {scan.vt_threat_name && <Row label="Threat name" value={scan.vt_threat_name} highlight="red" mono />}
          {scan.sha256 && <Row label="SHA256" value={scan.sha256.slice(0, 24) + '…'} mono />}
          <Row label="Event type" value={scan.event_type} />
        </div>
      )}
    </div>
  )
}

function Row({ label, value, highlight, mono }) {
  const col = highlight === 'red'    ? 'text-red-400'
            : highlight === 'orange' ? 'text-orange-400'
            : highlight === 'yellow' ? 'text-yellow-400'
            : highlight === 'green'  ? 'text-green-400'
            : 'text-text-primary'
  return (
    <div className="flex items-start gap-2">
      <span className="w-24 text-text-muted shrink-0">{label}</span>
      <span className={`${col} ${mono ? 'font-mono' : ''} break-all`}>{value}</span>
    </div>
  )
}

/* ─── User Group (admin view) ──────────────────────────────── */
function UserGroup({ userId, scans, filter, canAddNote, onNoteSubmit, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen)

  const visible = filter === 'ALL' ? scans : scans.filter(s => s.final_risk_tier === filter)
  const critCount = scans.filter(s => s.final_risk_tier === 'CRITICAL').length
  const highCount = scans.filter(s => s.final_risk_tier === 'HIGH').length
  const initials  = userId.split('@')[0].slice(0, 2).toUpperCase()

  return (
    <div className="rounded-lg border border-border bg-bg-900 overflow-hidden">
      {/* User header row — click to expand/collapse */}
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-3 px-4 py-3 bg-bg-800 hover:bg-bg-700 transition-colors text-left"
      >
        {/* Avatar */}
        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
          style={{ background: 'rgba(14,165,233,0.15)', border: '1px solid rgba(14,165,233,0.3)' }}>
          <span className="text-xs font-bold" style={{ color: '#0ea5e9' }}>{initials}</span>
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-text-primary truncate">{userId}</p>
          <p className="text-xs text-text-muted">{scans.length} file{scans.length !== 1 ? 's' : ''} scanned</p>
        </div>

        {/* Risk summary badges */}
        <div className="flex items-center gap-1.5 shrink-0">
          {critCount > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border"
              style={{ color: '#dc2626', background: '#fef2f2', borderColor: '#fecaca' }}>
              {critCount} CRITICAL
            </span>
          )}
          {highCount > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border"
              style={{ color: '#ea580c', background: '#fff7ed', borderColor: '#fed7aa' }}>
              {highCount} HIGH
            </span>
          )}
          {critCount === 0 && highCount === 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border"
              style={{ color: '#16a34a', background: '#f0fdf4', borderColor: '#bbf7d0' }}>
              Clean
            </span>
          )}
          {open ? <ChevronUp size={13} className="text-text-muted ml-1" /> : <ChevronDown size={13} className="text-text-muted ml-1" />}
        </div>
      </button>

      {/* Scan cards */}
      {open && (
        <div className="p-3 space-y-2 border-t border-border">
          {visible.length === 0 ? (
            <p className="text-xs text-text-muted text-center py-4">No {filter.toLowerCase()} scans for this user.</p>
          ) : (
            visible.map(scan => (
              <ScanCard
                key={scan.id}
                scan={scan}
                canAddNote={canAddNote}
                onNoteSubmit={onNoteSubmit}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

export default function FileScanHistory() {
  const user    = getUser()
  const isAdmin = hasRole(['admin', 'it_head'])

  const [scans, setScans]     = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter]   = useState('ALL')

  const fetchScans = () => {
    setLoading(true)
    const url = isAdmin
      ? '/ingestion/file-scans?limit=500'
      : `/ingestion/file-scans?user_id=${encodeURIComponent(user?.email || '')}&limit=200`
    api.get(url)
      .then(r => setScans(r.data?.length ? r.data : DUMMY_SCANS))
      .catch(() => setScans(DUMMY_SCANS))
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchScans() }, [])

  const handleNoteUpdate = (eventId, note) => {
    setScans(prev => prev.map(s =>
      s.id === eventId ? { ...s, admin_note: note, admin_note_at: new Date().toISOString() } : s
    ))
  }

  const FILTERS = [
    { key: 'ALL',      label: 'All' },
    { key: 'CRITICAL', label: 'Critical' },
    { key: 'HIGH',     label: 'High' },
    { key: 'MEDIUM',   label: 'Medium' },
    { key: 'LOW',      label: 'Low' },
  ]

  // Group by user_id for admin view
  const grouped = scans.reduce((acc, s) => {
    if (!acc[s.user_id]) acc[s.user_id] = []
    acc[s.user_id].push(s)
    return acc
  }, {})

  // Sort users: those with CRITICAL first
  const sortedUsers = Object.keys(grouped).sort((a, b) => {
    const aCrit = grouped[a].filter(s => s.final_risk_tier === 'CRITICAL').length
    const bCrit = grouped[b].filter(s => s.final_risk_tier === 'CRITICAL').length
    return bCrit - aCrit
  })

  const totalCritical = scans.filter(s => s.final_risk_tier === 'CRITICAL').length
  const totalHigh     = scans.filter(s => s.final_risk_tier === 'HIGH').length
  const totalMedium   = scans.filter(s => s.final_risk_tier === 'MEDIUM').length

  // For non-admin flat view
  const visibleFlat = filter === 'ALL' ? scans : scans.filter(s => s.final_risk_tier === filter)

  return (
    <AppLayout title="File Scan History" subtitle="Endpoint file threat detection results">
      <div className="space-y-4">

        {/* Summary + refresh row */}
        <div className="flex items-center gap-3 flex-wrap">
          {totalCritical > 0 && (
            <span className="text-xs font-bold px-2.5 py-1 rounded-full border"
              style={{ color: '#dc2626', background: '#fef2f2', borderColor: '#fecaca' }}>
              {totalCritical} Critical
            </span>
          )}
          {totalHigh > 0 && (
            <span className="text-xs font-bold px-2.5 py-1 rounded-full border"
              style={{ color: '#ea580c', background: '#fff7ed', borderColor: '#fed7aa' }}>
              {totalHigh} High
            </span>
          )}
          {totalMedium > 0 && (
            <span className="text-xs font-bold px-2.5 py-1 rounded-full border"
              style={{ color: '#ca8a04', background: '#fefce8', borderColor: '#fde047' }}>
              {totalMedium} Medium
            </span>
          )}
          <button
            onClick={fetchScans}
            className="ml-auto flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary transition-colors"
          >
            <RefreshCw size={12} /> Refresh
          </button>
        </div>

        <Card bodyClass="">
          {/* Filter tabs */}
          <div className="flex gap-1 px-4 pt-1" style={{ borderBottom: '1px solid #f1f5f9' }}>
            {FILTERS.map(f => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className="px-3 py-2 text-xs font-medium border-b-2 transition-colors"
                style={filter === f.key
                  ? { borderColor: '#0ea5e9', color: '#0ea5e9' }
                  : { borderColor: 'transparent', color: '#94a3b8' }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="p-3">
            {loading ? (
              <div className="space-y-2 py-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-14 shimmer rounded-lg" />
                ))}
              </div>
            ) : scans.length === 0 ? (
              <Empty icon={ScanLine} title="No file scans yet">
                Start the endpoint agent and drop a file into your Downloads folder.
              </Empty>
            ) : isAdmin ? (
              /* Admin: grouped by user */
              <div className="space-y-2">
                {sortedUsers.map((uid, i) => (
                  <UserGroup
                    key={uid}
                    userId={uid}
                    scans={grouped[uid]}
                    filter={filter}
                    canAddNote={true}
                    onNoteSubmit={handleNoteUpdate}
                    defaultOpen={i === 0}
                  />
                ))}
              </div>
            ) : (
              /* Regular user: flat list */
              <div className="space-y-2">
                {visibleFlat.length === 0 ? (
                  <Empty title={`No ${filter.toLowerCase()} risk scans`} />
                ) : (
                  visibleFlat.map(scan => (
                    <ScanCard
                      key={scan.id}
                      scan={scan}
                      canAddNote={false}
                      onNoteSubmit={handleNoteUpdate}
                    />
                  ))
                )}
              </div>
            )}
          </div>
        </Card>
      </div>
    </AppLayout>
  )
}
