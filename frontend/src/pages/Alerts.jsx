import { useState, useEffect } from 'react'
import { ChevronDown, ChevronUp, Check, Monitor, Usb, FileUp, FileDown,
  Clock, Shield, Wifi, WifiOff, Globe, Mail, AlertTriangle, Bell, RefreshCw,
  ScanLine, ShieldAlert, ShieldCheck, ShieldQuestion, Activity, Flame, TrendingUp, Minus } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge, StatusBadge } from '../components/ui/Badge'
import api from '../api/client'
import { formatDate } from '../utils/format'

const utcDate = (iso) =>
  iso ? new Date(!iso.endsWith('Z') && !iso.match(/[+-]\d{2}:\d{2}$/) ? iso + 'Z' : iso) : null

function parseHostname(message = '') {
  const m = message.match(/ on ([^\s.]+)\./)
  return m ? m[1] : null
}
function parseEventLabel(message = '') {
  const m = message.match(/^([^-]+)-/)
  return m ? m[1].trim() : null
}
function formatBytes(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'
const FETCH_LIMIT = 500
// Cap on alerts rendered for one endpoint - its true total comes from /alerts/stats.
const DETAIL_LIMIT = 200

const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca', rgb: '220,38,38' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa', rgb: '234,88,12' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047', rgb: '202,138,4' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', rgb: '22,163,74' },
}

const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

/* ─── AlertCard ──────────────────────────────────────────────── */
function AlertCard({ alert, onAck }) {
  const [expanded, setExpanded] = useState(false)
  const [explain, setExplain]   = useState(null)
  const [acking, setAcking]     = useState(false)

  const loadExplain = () => {
    if (expanded) { setExpanded(false); return }
    if (!explain) {
      api.get(`/explain/user/${alert.user_id}`)
        .then(r => setExplain(r.data))
        .catch(() => setExplain({}))
    }
    setExpanded(true)
  }

  const ack = (e) => {
    e.stopPropagation()
    setAcking(true)
    api.put(`/alerts/${alert.id}/acknowledge`)
      .then(() => onAck(alert.id))
      .catch(() => onAck(alert.id))
      .finally(() => setAcking(false))
  }

  const eventLabel   = parseEventLabel(alert.message)
  const cleanMessage = (alert.message || '').replace(/^\[BTI Alert\]\s*/i, '')
  const b            = BAND[alert.risk_band] || BAND.LOW

  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      <div className="flex">
        <div className="w-1 shrink-0" style={{ backgroundColor: b.color }} />
        <div className="flex-1 min-w-0 px-4 py-3.5">
          <div className="flex items-center gap-2 flex-wrap">
            <RiskBadge band={alert.risk_band} />
            <StatusBadge status={alert.status} />
            {alert.email_status === 'sent' && (
              <span className="flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full"
                style={{ color: '#16a34a', background: 'rgba(22,163,74,0.10)' }}>
                <Mail size={9} /> Email Sent
              </span>
            )}
            <span className="ml-auto text-[11px] text-text-muted flex items-center gap-1 shrink-0">
              <Clock size={10} /> {formatDate(alert.created_at)}
            </span>
          </div>
          {eventLabel && (
            <p className="text-sm font-semibold text-text-primary mt-2 leading-snug">{eventLabel}</p>
          )}
          <p className="text-xs text-text-secondary mt-1 leading-relaxed line-clamp-2">
            {eventLabel ? cleanMessage.replace(eventLabel, '').replace(/^[-\s]+/, '') : cleanMessage}
          </p>
          {expanded && explain && (
            <div className="mt-3 rounded-xl p-3 space-y-2 animate-fade-in"
              style={{ background: b.bg, border: `1px solid ${b.border}` }}>
              <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Top Risk Drivers</p>
              {(explain.top_features || []).slice(0, 4).map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className={`font-bold text-sm ${f.direction === 'increased_risk' ? 'text-red-500' : 'text-green-500'}`}>
                    {f.direction === 'increased_risk' ? '↑' : '↓'}
                  </span>
                  <span className="flex-1 text-xs text-text-secondary capitalize">{f.feature?.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-[11px] text-text-muted">SHAP {f.shap_value?.toFixed(3)}</span>
                </div>
              ))}
              {(!explain.top_features || !explain.top_features.length) && (
                <p className="text-xs text-text-muted">No explanation data.</p>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col items-center justify-start gap-1.5 px-2 py-3 shrink-0"
          style={{ borderLeft: '1px solid #f1f5f9' }}>
          <button onClick={loadExplain} title={expanded ? 'Hide' : 'Explain risk'}
            className="p-1.5 rounded-lg hover:bg-bg-800 text-text-muted hover:text-text-primary transition-colors">
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          <button onClick={ack} disabled={acking} title="Acknowledge"
            className="p-1.5 rounded-lg hover:bg-green-50 text-text-muted hover:text-green-600 transition-colors disabled:opacity-40">
            <Check size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── USB Panel ──────────────────────────────────────────────── */
function UsbActivityPanel({ userId }) {
  const [sessions, setSessions] = useState(null)
  const [loading, setLoading]   = useState(true)

  useEffect(() => {
    let alive = true
    const fetchAll = () =>
      api.get(`/usb/activity/${userId}`)
        .then(r => { if (alive) { setSessions(r.data || []); setLoading(false) } })
        .catch(() => { if (alive) { setSessions([]); setLoading(false) } })
    fetchAll()
    const token = localStorage.getItem('bti_token')
    const es    = new EventSource(`${API_BASE}/usb/stream/${userId}${token ? `?token=${token}` : ''}`)
    es.onmessage = (e) => { try { const d = JSON.parse(e.data); if (d.type !== 'connected') fetchAll() } catch {} }
    es.onerror   = () => {}
    // Poll every 15s as a fallback - SSE drops silently after a backend restart
    const poll = setInterval(fetchAll, 15000)
    return () => { alive = false; es.close(); clearInterval(poll) }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-8 text-center">Loading USB activity…</p>
  if (!sessions?.length) return <p className="text-xs text-text-muted py-8 text-center">No USB activity recorded.</p>

  return (
    <div className="space-y-3">
      {sessions.map((session, i) => (
        <div key={i} className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid #f1f5f9', background: '#fafafa' }}>
            <Usb size={13} style={{ color: '#0891b2' }} className="shrink-0" />
            <span className="text-xs font-semibold text-text-primary">{session.device_name}</span>
            <span className="text-xs text-text-muted ml-auto">Drive: {session.drive}</span>
          </div>
          <div className="px-4 py-3 space-y-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
              <span className="text-green-600 font-medium">Inserted</span>
              <span className="text-text-muted ml-auto">{utcDate(session.inserted_at)?.toLocaleTimeString()}</span>
            </div>
            {session.files.length > 0 ? (
              <div className="ml-3 border-l-2 border-border pl-3 space-y-1.5">
                {session.files.map((f, fi) => (
                  <div key={fi} className="flex items-start gap-2 text-xs py-0.5">
                    {f.direction === 'OUT'
                      ? <FileUp   size={11} style={{ color: '#ea580c' }} className="shrink-0 mt-0.5" />
                      : <FileDown size={11} style={{ color: '#0891b2' }} className="shrink-0 mt-0.5" />}
                    <div className="flex-1 min-w-0">
                      <span className="font-semibold" style={{ color: f.direction === 'OUT' ? '#ea580c' : '#0891b2' }}>
                        {f.direction === 'OUT' ? '↑ TO USB' : '↓ FROM USB'}:&nbsp;
                      </span>
                      <span className="text-text-primary break-all">{f.file_name}</span>
                      {f.file_size_bytes > 0 && <span className="text-text-muted ml-1">({formatBytes(f.file_size_bytes)})</span>}
                      {f.destination_path && (
                        <div className="text-text-muted break-all mt-0.5">→ pasted to: {f.destination_path}</div>
                      )}
                    </div>
                    <span className="text-text-muted shrink-0">{utcDate(f.timestamp)?.toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-muted ml-3 pl-3 border-l-2 border-border">No file transfers</p>
            )}
            {session.ejected_at ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                <span className="font-medium" style={{ color: '#dc2626' }}>Ejected</span>
                <span className="text-text-muted ml-auto">{utcDate(session.ejected_at)?.toLocaleTimeString()}</span>
              </div>
            ) : Date.now() - (utcDate(session.inserted_at)?.getTime() ?? 0) > 6 * 60 * 60 * 1000 ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                <span className="text-text-muted">Session ended (agent offline)</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse shrink-0" />
                <span className="text-yellow-600 font-medium">Still connected</span>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ─── Email Panel ────────────────────────────────────────────── */
function EmailActivityPanel({ userId }) {
  const [events, setEvents]   = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api.get(`/connectors/gmail/activity/${userId}`)
      .then(r => { if (alive) { setEvents(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setEvents([]); setLoading(false) } })
    return () => { alive = false }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-8 text-center">Loading email activity…</p>
  if (!events?.filter(e => e.emails_sent > 0).length)
    return <p className="text-xs text-text-muted py-8 text-center">No email activity recorded.</p>

  return (
    <div className="space-y-2">
      {events.filter(ev => ev.emails_sent > 0).map((ev) => (
        <div key={ev.id} className="bg-white rounded-2xl px-4 py-3 flex items-center gap-3" style={{ boxShadow: CARD_SHADOW }}>
          <Mail size={14} style={{ color: '#0891b2' }} className="shrink-0" />
          <div className="flex-1 min-w-0 text-xs">
            <span className="font-semibold text-text-primary">{ev.emails_sent} sent</span>
            {ev.emails_after_hours > 0 && <span className="ml-2 font-medium" style={{ color: '#ea580c' }}>⚠ {ev.emails_after_hours} after hours</span>}
            {ev.avg_attachments > 0 && <span className="ml-2 text-text-muted">{ev.avg_attachments} avg attachments</span>}
          </div>
          <span className="text-[11px] text-text-muted shrink-0 flex items-center gap-1">
            <Clock size={10} />{ev.timestamp ? utcDate(ev.timestamp)?.toLocaleTimeString() : '-'}
          </span>
        </div>
      ))}
    </div>
  )
}

/* ─── VPN Panel ──────────────────────────────────────────────── */
function VpnActivityPanel({ userId }) {
  const [events, setEvents]   = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api.get(`/connectors/vpn/activity/${userId}`)
      .then(r => { if (alive) { setEvents(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setEvents([]); setLoading(false) } })
    return () => { alive = false }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-8 text-center">Loading VPN activity…</p>
  if (!events?.length) return <p className="text-xs text-text-muted py-8 text-center">No VPN activity recorded.</p>

  return (
    <div className="space-y-2">
      {events.map((ev) => {
        const isConnect = ev.action === 'CONNECT'
        return (
          <div key={ev.id} className="bg-white rounded-2xl px-4 py-3 flex items-center gap-3" style={{ boxShadow: CARD_SHADOW }}>
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: isConnect ? '#16a34a' : '#dc2626' }} />
            <span className="text-xs font-semibold w-24 shrink-0" style={{ color: isConnect ? '#16a34a' : '#dc2626' }}>
              {isConnect ? 'Connected' : 'Disconnected'}
            </span>
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              {isConnect
                ? <Wifi size={11} style={{ color: '#0891b2' }} className="shrink-0" />
                : <WifiOff size={11} className="text-text-muted shrink-0" />}
              <span className="text-xs text-text-primary truncate">{ev.gateway || 'VPN'}</span>
            </div>
            {ev.client_ip && ev.client_ip !== 'browser-extension' && (
              <div className="flex items-center gap-1.5 shrink-0">
                <Globe size={10} style={{ color: ev.external ? '#ea580c' : '#94a3b8' }} />
                <span className="text-xs font-mono" style={{ color: ev.external ? '#ea580c' : '#94a3b8' }}>{ev.client_ip}</span>
                {ev.external && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                    style={{ background: 'rgba(234,88,12,0.12)', color: '#ea580c' }}>External</span>
                )}
              </div>
            )}
            <span className="text-[11px] text-text-muted shrink-0 flex items-center gap-1">
              <Clock size={10} />{ev.timestamp ? utcDate(ev.timestamp)?.toLocaleTimeString() : '-'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ─── File Scan Panel ────────────────────────────────────────── */
function FileScanPanel({ userId }) {
  const [scans, setScans]     = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api.get(`/ingestion/file-scans?user_id=${encodeURIComponent(userId)}&limit=50`)
      .then(r => { if (alive) { setScans(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setScans([]); setLoading(false) } })
    return () => { alive = false }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-8 text-center">Loading file scans…</p>
  if (!scans?.length) return <p className="text-xs text-text-muted py-8 text-center">No file scans recorded.</p>

  return (
    <div className="space-y-2">
      {scans.map((scan) => {
        const tier = scan.final_risk_tier || 'UNKNOWN'
        const b    = BAND[tier] || { color: '#94a3b8', bg: '#f8fafc', border: '#e2e8f0', rgb: '148,163,184' }
        const VerdictIcon  = scan.is_malicious ? ShieldAlert : scan.is_disguised ? ShieldQuestion : ShieldCheck
        const verdictColor = scan.is_malicious ? '#dc2626' : scan.is_disguised ? '#ea580c' : '#16a34a'

        return (
          <div key={scan.id} className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
            <div className="flex items-center gap-2.5 px-4 py-2.5" style={{ borderBottom: '1px solid #f1f5f9', background: '#fafafa' }}>
              <VerdictIcon size={14} style={{ color: verdictColor }} className="shrink-0" />
              <span className="flex-1 min-w-0 text-xs font-semibold text-text-primary truncate">{scan.filename}</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: `rgba(${b.rgb},0.12)`, color: b.color }}>
                {tier}
              </span>
              <span className="text-[11px] text-text-muted shrink-0 flex items-center gap-1">
                <Clock size={10} />{scan.timestamp ? utcDate(scan.timestamp)?.toLocaleTimeString() : '-'}
              </span>
            </div>
            <div className="px-4 py-3 space-y-1.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="w-20 text-text-muted shrink-0">Extension</span>
                <span className="text-text-primary font-mono">{scan.extension || '-'}</span>
                {scan.is_disguised && scan.real_extension && (
                  <span className="font-medium ml-1" style={{ color: '#ea580c' }}>⚠ actually {scan.real_extension}</span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="w-20 text-text-muted shrink-0">VirusTotal</span>
                {scan.vt_checked
                  ? scan.vt_malicious > 0
                    ? <span className="font-medium" style={{ color: '#dc2626' }}>{scan.vt_malicious}/{scan.vt_engines_total} flagged</span>
                    : scan.vt_suspicious > 0
                    ? <span className="font-medium" style={{ color: '#ca8a04' }}>{scan.vt_suspicious} suspicious</span>
                    : <span style={{ color: '#16a34a' }}>Clean</span>
                  : <span className="text-text-muted">Not checked</span>
                }
              </div>
              {scan.vt_threat_name && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="w-20 text-text-muted shrink-0">Threat</span>
                  <span className="font-mono" style={{ color: '#dc2626' }}>{scan.vt_threat_name}</span>
                </div>
              )}
              {scan.sha256 && (
                <div className="flex items-start gap-2 text-xs">
                  <span className="w-20 text-text-muted shrink-0">SHA256</span>
                  <span className="text-text-muted font-mono text-[11px] break-all">{scan.sha256.slice(0, 20)}…</span>
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ─── Detail Pane ────────────────────────────────────────────── */
function DetailPane({ pc, onAck, filter }) {
  const [tab, setTab] = useState('alerts')

  const filtered = filter === 'ALL' ? pc.alerts : pc.alerts.filter(a => a.risk_band === filter)
  const topBand  = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].find(b => pc.bands?.[b] > 0) || 'LOW'
  const b        = BAND[topBand]

  const TABS = [
    { key: 'alerts', label: 'Alerts',     icon: Bell,     count: pc.total ?? pc.alerts.length },
    { key: 'scans',  label: 'File Scans', icon: ScanLine, count: null },
    { key: 'usb',    label: 'USB',        icon: Usb,      count: null },
    { key: 'vpn',    label: 'VPN',        icon: Shield,   count: null },
    { key: 'email',  label: 'Email',      icon: Mail,     count: null },
  ]

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      {/* Header */}
      <div className="px-5 py-4 shrink-0" style={{ borderBottom: '1px solid #f1f5f9' }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-bold text-white text-sm"
            style={{ background: b.color }}>
            {(pc.userId || '?')[0]?.toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-bold text-text-primary text-[15px] truncate">{pc.userId}</h2>
            <p className="text-xs text-text-muted mt-0.5">
              {pc.hostname ? `Endpoint: ${pc.hostname}` : 'Endpoint Agent'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(band => {
              const n = pc.bands?.[band] ?? pc.alerts.filter(a => a.risk_band === band).length
              if (!n) return null
              const s = BAND[band]
              return (
                <span key={band} className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                  style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
                  {n} {band}
                </span>
              )
            })}
          </div>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex overflow-x-auto shrink-0 px-4 gap-0.5"
        style={{ borderBottom: '1px solid #f1f5f9', background: '#fafafa' }}>
        {TABS.map(({ key, label, icon: Icon, count }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 px-3 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              tab === key
                ? 'border-[#0ea5e9] text-[#0ea5e9]'
                : 'border-transparent text-text-muted hover:text-text-primary hover:border-border'
            }`}>
            <Icon size={12} />
            {label}
            {count !== null && (
              <span className={`ml-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                tab === key ? 'text-[#0ea5e9]' : 'text-text-muted'
              }`} style={tab === key ? { background: 'rgba(14,165,233,0.10)' } : { background: '#f1f5f9' }}>
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5" style={{ background: '#f8fafc' }}>
        {tab === 'alerts' && (
          filtered.length === 0
            ? <div className="text-center py-12 text-text-muted text-sm">No alerts match the current filter.</div>
            : filtered.map(a => <AlertCard key={a.id} alert={a} onAck={onAck} />)
        )}
        {tab === 'scans' && <FileScanPanel       userId={pc.userId} />}
        {tab === 'usb'   && <UsbActivityPanel   userId={pc.userId} />}
        {tab === 'vpn'   && <VpnActivityPanel   userId={pc.userId} />}
        {tab === 'email' && <EmailActivityPanel userId={pc.userId} />}
      </div>
    </div>
  )
}

/* ─── Page ───────────────────────────────────────────────────── */
export default function Alerts() {
  const [alerts, setAlerts]     = useState([])
  const [stats, setStats]       = useState(null)
  const [epAlerts, setEpAlerts] = useState({})
  const [loading, setLoading]   = useState(true)
  const [filter, setFilter]     = useState('ALL')
  const [selected, setSelected] = useState(null)

  const fetchAlerts = () => {
    // The list is capped at FETCH_LIMIT, so the tiles cannot be derived from it -
    // they come from /alerts/stats, which aggregates the whole table server-side.
    api.get('/alerts/stats')
      .then(r => setStats(r.data))
      .catch(() => setStats(null))

    api.get(`/alerts?limit=${FETCH_LIMIT}`)
      .then(r => setAlerts(r.data || []))
      .catch(() => setAlerts([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchAlerts()
    const t = setInterval(fetchAlerts, 15000)
    return () => clearInterval(t)
  }, [])

  const onAck = (id) => setAlerts(v => v.filter(x => x.id !== id))

  // Load the selected endpoint's own alerts: an endpoint past the global page
  // limit would otherwise show few or none of its alerts in the detail pane.
  useEffect(() => {
    if (!selected) return
    api.get(`/alerts?user_id=${encodeURIComponent(selected)}&limit=${DETAIL_LIMIT}`)
      // The backend matches user_id as a substring, so re-check exactly here.
      .then(r => setEpAlerts(m => ({ ...m, [selected]: (r.data || []).filter(a => a.user_id === selected) })))
      .catch(() => {})
  }, [selected])

  const grouped = alerts.reduce((acc, a) => {
    const key = a.user_id
    if (!acc[key]) acc[key] = { userId: key, hostname: parseHostname(a.message), alerts: [] }
    acc[key].alerts.push(a)
    if (!acc[key].hostname) acc[key].hostname = parseHostname(a.message)
    return acc
  }, {})

  // Endpoints come from the server-side aggregate so every endpoint appears with
  // its true band counts; the fetched page only supplies alert bodies to display.
  const ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
  const pcs = (stats?.by_endpoint?.length
    ? stats.by_endpoint.map(e => ({
        userId:   e.user_id,
        hostname: grouped[e.user_id]?.hostname || '',
        bands:    { CRITICAL: e.CRITICAL, HIGH: e.HIGH, MEDIUM: e.MEDIUM, LOW: e.LOW },
        total:    e.total,
        alerts:   epAlerts[e.user_id] || grouped[e.user_id]?.alerts || [],
      }))
    : Object.values(grouped).map(g => ({
        ...g,
        bands: ORDER.reduce((m, b) => ({ ...m, [b]: g.alerts.filter(a => a.risk_band === b).length }), {}),
        total: g.alerts.length,
      }))
  ).sort((a, b) => ORDER.findIndex(b2 => a.bands[b2] > 0) - ORDER.findIndex(b2 => b.bands[b2] > 0))

  // Auto-select first endpoint on load
  useEffect(() => {
    if (pcs.length && !selected) setSelected(pcs[0].userId)
  }, [pcs.length])

  // When filter changes, if selected endpoint has no matching alerts, switch to first that does
  useEffect(() => {
    if (filter === 'ALL') return
    const current = pcs.find(p => p.userId === selected)
    if (!(current?.bands[filter] > 0)) {
      const first = pcs.find(p => p.bands[filter] > 0)
      if (first) setSelected(first.userId)
    }
  }, [filter])

  // Server-side totals when available; the capped list is only a fallback, and
  // undercounts whenever there are more than FETCH_LIMIT alerts.
  const counts = stats ? {
    ALL:      stats.total,
    CRITICAL: stats.CRITICAL,
    HIGH:     stats.HIGH,
    MEDIUM:   stats.MEDIUM,
    LOW:      stats.LOW,
  } : {
    ALL:      alerts.length,
    CRITICAL: alerts.filter(a => a.risk_band === 'CRITICAL').length,
    HIGH:     alerts.filter(a => a.risk_band === 'HIGH').length,
    MEDIUM:   alerts.filter(a => a.risk_band === 'MEDIUM').length,
    LOW:      alerts.filter(a => a.risk_band === 'LOW').length,
  }

  // Only show endpoints that have alerts matching the active filter
  const visiblePcs = filter === 'ALL'
    ? pcs
    : pcs.filter(p => p.bands[filter] > 0)

  const selectedPc = visiblePcs.find(p => p.userId === selected)

  const STAT_TILES = [
    { label: 'Active Alerts', value: counts.ALL,      color: '#0f172a', bg: '#f1f5f9', Icon: Bell        },
    { label: 'Critical',      value: counts.CRITICAL, color: '#dc2626', bg: '#fef2f2', Icon: ShieldAlert  },
    { label: 'High',          value: counts.HIGH,     color: '#ea580c', bg: '#fff7ed', Icon: Flame        },
    { label: 'Medium',        value: counts.MEDIUM,   color: '#ca8a04', bg: '#fefce8', Icon: TrendingUp   },
    { label: 'Low',           value: counts.LOW,      color: '#16a34a', bg: '#f0fdf4', Icon: Minus        },
  ]

  return (
    <AppLayout title="Alert Inbox" subtitle="Real-time threat notifications" onRefresh={fetchAlerts} loading={loading} fullHeight>
      <div className="flex flex-col h-full gap-4">

        {/* ── Stats row ── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 shrink-0">
          {STAT_TILES.map(({ label, value, color, bg, Icon }) => (
            <div key={label} className="bg-white rounded-2xl px-4 py-3.5 flex items-center gap-3"
              style={{ boxShadow: CARD_SHADOW }}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: bg }}>
                <Icon size={16} style={{ color }} />
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold leading-none" style={{ color }}>{value}</p>
                <p className="text-[11px] text-text-secondary mt-0.5 leading-none">{label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ── Main content ── */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-text-muted text-sm">Loading alerts…</div>
        ) : pcs.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-white rounded-2xl" style={{ boxShadow: CARD_SHADOW }}>
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center" style={{ background: '#f0fdf4' }}>
              <ShieldCheck size={26} style={{ color: '#16a34a' }} />
            </div>
            <p className="font-semibold text-text-primary">All clear</p>
            <p className="text-sm text-text-muted">No active alerts across all endpoints.</p>
          </div>
        ) : (
          <div className="flex flex-col md:flex-row flex-1 min-h-0 gap-3">

            {/* ── Left: endpoint list ── */}
            <div className="w-full md:w-72 shrink-0 flex flex-col bg-white rounded-2xl overflow-hidden max-h-48 md:max-h-none"
              style={{ boxShadow: CARD_SHADOW }}>
              {/* List header with filter */}
              <div className="px-4 py-3 shrink-0 flex items-center gap-2 flex-wrap"
                style={{ borderBottom: '1px solid #f1f5f9' }}>
                <p className="text-[11px] font-bold text-text-muted uppercase tracking-wider flex-1">
                  Endpoints · {visiblePcs.length}
                </p>
                <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: '#f1f5f9' }}>
                  {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition-all ${
                        filter === f ? 'bg-white text-text-primary shadow-sm' : 'text-text-muted hover:text-text-primary'
                      }`}>
                      {f === 'ALL' ? 'All' : f[0] + f.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto py-2 px-2">
                {visiblePcs.map(pc => {
                  const topBand  = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].find(b => pc.bands[b] > 0) || 'LOW'
                  const b        = BAND[topBand]
                  const isActive = selected === pc.userId
                  const badge    = filter === 'ALL' ? pc.total : pc.bands[filter]

                  return (
                    <button key={pc.userId} onClick={() => setSelected(pc.userId)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all mb-1 ${
                        isActive ? '' : 'hover:bg-bg-800'
                      }`}
                      style={isActive ? { background: b.bg, border: `1px solid ${b.border}` } : { border: '1px solid transparent' }}>
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold text-white shrink-0"
                        style={{ background: b.color }}>
                        {(pc.userId || '?')[0]?.toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-text-primary truncate">{pc.userId}</p>
                        {pc.hostname && <p className="text-[11px] text-text-muted truncate">{pc.hostname}</p>}
                      </div>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0"
                        style={{ background: `rgba(${b.rgb},0.15)`, color: b.color }}>
                        {badge}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* ── Right: detail pane ── */}
            <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
              {selectedPc
                ? <DetailPane pc={selectedPc} onAck={onAck} filter={filter} />
                : <div className="flex-1 flex items-center justify-center text-text-muted text-sm bg-white rounded-2xl"
                    style={{ boxShadow: CARD_SHADOW }}>Select an endpoint from the list</div>
              }
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
