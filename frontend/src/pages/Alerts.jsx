import { useState, useEffect } from 'react'
import { ChevronDown, ChevronUp, Check, Monitor, Usb, FileUp, FileDown,
  Clock, Shield, Wifi, WifiOff, Globe, Mail, AlertTriangle, Bell, RefreshCw } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge, StatusBadge } from '../components/ui/Badge'
import api from '../api/client'
import { formatDate } from '../utils/format'

/* ─── helpers (unchanged logic) ────────────────────────────── */
const utcDate = (iso) =>
  iso ? new Date(!iso.endsWith('Z') && !iso.match(/[+-]\d{2}:\d{2}$/) ? iso + 'Z' : iso) : null

function parseHostname(message = '') {
  const m = message.match(/ on ([^\s.]+)\./)
  return m ? m[1] : null
}
function parseEventLabel(message = '') {
  const m = message.match(/^([^—]+)—/)
  return m ? m[1].trim() : null
}
function formatBytes(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'

const EMAIL_BADGE = {
  sent:   { label: 'Email Sent',     cls: 'text-green-400 bg-green-400/10 border-green-400/20' },
  failed: { label: 'Email Not Sent', cls: 'text-text-muted bg-bg-900 border-border' },
}

const SEVERITY_STYLE = {
  CRITICAL: { dot: '#ef4444', bar: 'bg-red-500',    label: 'text-red-400',    badge: 'bg-red-500/15 text-red-400 border-red-500/30'    },
  HIGH:     { dot: '#f97316', bar: 'bg-orange-500', label: 'text-orange-400', badge: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
  MEDIUM:   { dot: '#eab308', bar: 'bg-yellow-500', label: 'text-yellow-400', badge: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30' },
  LOW:      { dot: '#22c55e', bar: 'bg-green-500',  label: 'text-green-400',  badge: 'bg-green-500/15 text-green-400 border-green-500/30'  },
}

/* ─── AlertCard ─────────────────────────────────────────────── */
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
  const sty          = SEVERITY_STYLE[alert.risk_band] || SEVERITY_STYLE.LOW

  return (
    <div className="rounded-lg border border-border bg-bg-900 overflow-hidden group hover:border-border-hover transition-colors">
      <div className="flex gap-0">
        {/* Severity strip */}
        <div className={`w-1 shrink-0 ${sty.bar}`} />

        <div className="flex-1 min-w-0 p-3">
          {/* Top row: badges + time */}
          <div className="flex items-center gap-2 flex-wrap">
            <RiskBadge band={alert.risk_band} />
            <StatusBadge status={alert.status} />
            {EMAIL_BADGE[alert.email_status] && (
              <span className={`flex items-center gap-1 text-xs font-medium border rounded px-1.5 py-0.5 ${EMAIL_BADGE[alert.email_status].cls}`}>
                <Mail size={10} /> {EMAIL_BADGE[alert.email_status].label}
              </span>
            )}
            <span className="ml-auto text-xs text-text-muted">{formatDate(alert.created_at)}</span>
          </div>

          {/* Event title */}
          {eventLabel && (
            <p className="text-sm font-semibold text-text-primary mt-1.5">{eventLabel}</p>
          )}

          {/* Message body */}
          <p className="text-xs text-text-secondary mt-0.5 leading-relaxed line-clamp-2">
            {eventLabel ? cleanMessage.replace(eventLabel, '').replace(/^[—\s]+/, '') : cleanMessage}
          </p>

          {/* SHAP explanation */}
          {expanded && explain && (
            <div className="mt-2.5 rounded-md bg-bg-800 border border-border p-2.5 text-xs space-y-1.5 animate-fade-in">
              <p className="font-semibold text-text-primary text-xs mb-1">Top Risk Drivers</p>
              {(explain.top_features || []).slice(0, 4).map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className={f.direction === 'increased_risk' ? 'text-red-400' : 'text-green-400'}>
                    {f.direction === 'increased_risk' ? '↑' : '↓'}
                  </span>
                  <span className="flex-1 text-text-secondary capitalize">{f.feature?.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-text-muted">SHAP {f.shap_value?.toFixed(3)}</span>
                </div>
              ))}
              {(!explain.top_features || !explain.top_features.length) && (
                <p className="text-text-muted">No explanation data.</p>
              )}
            </div>
          )}
        </div>

        {/* Action buttons column */}
        <div className="flex flex-col items-center justify-start gap-1 p-2 border-l border-border bg-bg-800/50">
          <button
            onClick={loadExplain}
            title={expanded ? 'Hide' : 'Explain risk'}
            className="p-1.5 rounded hover:bg-bg-700 text-text-muted hover:text-text-primary transition-colors"
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          <button
            onClick={ack}
            disabled={acking}
            title="Acknowledge alert"
            className="p-1.5 rounded hover:bg-green-500/15 text-text-muted hover:text-green-400 transition-colors disabled:opacity-40"
          >
            <Check size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── USB Panel ─────────────────────────────────────────────── */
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
    return () => { alive = false; es.close() }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-6 text-center">Loading USB activity…</p>
  if (!sessions?.length) return <p className="text-xs text-text-muted py-6 text-center">No USB activity recorded.</p>

  return (
    <div className="space-y-3">
      {sessions.map((session, i) => (
        <div key={i} className="border border-border rounded-lg overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 bg-bg-800 border-b border-border">
            <Usb size={13} className="text-accent-blue shrink-0" />
            <span className="text-xs font-semibold text-text-primary">{session.device_name}</span>
            <span className="text-xs text-text-muted ml-auto">Drive: {session.drive}</span>
          </div>
          <div className="px-3 py-2 space-y-1.5 bg-bg-900">
            <div className="flex items-center gap-2 text-xs">
              <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
              <span className="text-green-400 font-medium">Inserted</span>
              <span className="text-text-muted ml-auto">{utcDate(session.inserted_at)?.toLocaleTimeString()}</span>
            </div>
            {session.files.length > 0 ? (
              <div className="ml-3 border-l border-border pl-3 space-y-1">
                {session.files.map((f, fi) => (
                  <div key={fi} className="flex items-start gap-2 text-xs py-0.5">
                    {f.direction === 'OUT'
                      ? <FileUp   size={10} className="text-risk-high shrink-0 mt-0.5" />
                      : <FileDown size={10} className="text-accent-blue shrink-0 mt-0.5" />}
                    <div className="flex-1 min-w-0">
                      <span className={`font-medium ${f.direction === 'OUT' ? 'text-risk-high' : 'text-accent-blue'}`}>
                        {f.direction === 'OUT' ? '↑ TO USB' : '↓ FROM USB'}:&nbsp;
                      </span>
                      <span className="text-text-primary break-all">{f.file_name}</span>
                      {f.file_size_bytes > 0 && <span className="text-text-muted ml-1">({formatBytes(f.file_size_bytes)})</span>}
                    </div>
                    <span className="text-text-muted shrink-0">{utcDate(f.timestamp)?.toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-muted ml-3 pl-3 border-l border-border">No file transfers</p>
            )}
            {session.ejected_at ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                <span className="text-red-400 font-medium">Ejected</span>
                <span className="text-text-muted ml-auto">{utcDate(session.ejected_at)?.toLocaleTimeString()}</span>
              </div>
            ) : Date.now() - (utcDate(session.inserted_at)?.getTime() ?? 0) > 6 * 60 * 60 * 1000 ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-gray-500 shrink-0" />
                <span className="text-text-muted">Session ended (agent offline)</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse shrink-0" />
                <span className="text-yellow-400 font-medium">Still connected</span>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ─── Email Panel ───────────────────────────────────────────── */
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

  if (loading) return <p className="text-xs text-text-muted py-6 text-center">Loading email activity…</p>
  if (!events?.filter(e => e.emails_sent > 0).length)
    return <p className="text-xs text-text-muted py-6 text-center">No email activity recorded.</p>

  return (
    <div className="space-y-2">
      {events.filter(ev => ev.emails_sent > 0).map((ev) => (
        <div key={ev.id} className="border border-border rounded-lg bg-bg-900 px-3 py-2.5 flex items-center gap-3">
          <Mail size={13} className="text-accent-blue shrink-0" />
          <div className="flex-1 min-w-0 text-xs">
            <span className="font-semibold text-text-primary">{ev.emails_sent} sent</span>
            {ev.emails_after_hours > 0 && <span className="ml-2 text-risk-high font-medium">⚠ {ev.emails_after_hours} after hours</span>}
            {ev.avg_attachments > 0 && <span className="ml-2 text-text-muted">{ev.avg_attachments} avg attachments</span>}
          </div>
          <span className="text-xs text-text-muted shrink-0 flex items-center gap-1">
            <Clock size={10} />{ev.timestamp ? utcDate(ev.timestamp)?.toLocaleTimeString() : '—'}
          </span>
        </div>
      ))}
    </div>
  )
}

/* ─── VPN Panel ─────────────────────────────────────────────── */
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

  if (loading) return <p className="text-xs text-text-muted py-6 text-center">Loading VPN activity…</p>
  if (!events?.length) return <p className="text-xs text-text-muted py-6 text-center">No VPN activity recorded.</p>

  return (
    <div className="space-y-2">
      {events.map((ev) => {
        const isConnect = ev.action === 'CONNECT'
        return (
          <div key={ev.id} className="border border-border rounded-lg bg-bg-900 px-3 py-2.5 flex items-center gap-3">
            <span className={`w-2 h-2 rounded-full shrink-0 ${isConnect ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className={`text-xs font-semibold w-20 shrink-0 ${isConnect ? 'text-green-400' : 'text-red-400'}`}>
              {isConnect ? 'Connected' : 'Disconnected'}
            </span>
            <div className="flex items-center gap-1 flex-1 min-w-0">
              {isConnect ? <Wifi size={10} className="text-accent-blue shrink-0" /> : <WifiOff size={10} className="text-text-muted shrink-0" />}
              <span className="text-xs text-text-primary truncate">{ev.gateway || 'VPN'}</span>
            </div>
            {ev.client_ip && ev.client_ip !== 'browser-extension' && (
              <div className="flex items-center gap-1 shrink-0">
                <Globe size={10} className={ev.external ? 'text-risk-high' : 'text-text-muted'} />
                <span className={`text-xs font-mono ${ev.external ? 'text-risk-high' : 'text-text-muted'}`}>{ev.client_ip}</span>
                {ev.external && <span className="text-xs bg-risk-high/10 text-risk-high border border-risk-high/20 rounded px-1 font-semibold">External</span>}
              </div>
            )}
            <span className="text-xs text-text-muted shrink-0 flex items-center gap-1">
              <Clock size={10} />{ev.timestamp ? utcDate(ev.timestamp)?.toLocaleTimeString() : '—'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ─── Detail pane (right side) ──────────────────────────────── */
function DetailPane({ pc, onAck, filter }) {
  const [tab, setTab] = useState('alerts')

  const filtered = filter === 'ALL' ? pc.alerts : pc.alerts.filter(a => a.risk_band === filter)
  const topBand  = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].find(b => pc.alerts.some(a => a.risk_band === b)) || 'LOW'
  const sty      = SEVERITY_STYLE[topBand]

  const TABS = [
    { key: 'alerts', label: `Alerts`,        icon: Bell,   count: pc.alerts.length },
    { key: 'usb',    label: 'USB',           icon: Usb,    count: null },
    { key: 'vpn',    label: 'VPN',           icon: Shield, count: null },
    { key: 'email',  label: 'Email',         icon: Mail,   count: null },
  ]

  return (
    <div className="flex flex-col h-full">
      {/* Endpoint header */}
      <div className="px-5 py-4 border-b border-border bg-bg-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-bg-700 border border-border">
            <Monitor size={18} className="text-text-secondary" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-bold text-text-primary text-base truncate">{pc.userId}</h2>
            <p className="text-xs text-text-muted mt-0.5">
              {pc.hostname ? `Endpoint: ${pc.hostname}` : 'Endpoint Agent'}
            </p>
          </div>
          {/* Severity counts */}
          <div className="flex items-center gap-2 shrink-0">
            {['CRITICAL', 'HIGH', 'MEDIUM'].map(b => {
              const n = pc.alerts.filter(a => a.risk_band === b).length
              if (!n) return null
              const s = SEVERITY_STYLE[b]
              return (
                <span key={b} className={`text-xs font-bold px-2.5 py-1 rounded-full border ${s.badge}`}>
                  {n} {b}
                </span>
              )
            })}
          </div>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-border bg-bg-900 shrink-0 px-4 pt-2">
        {TABS.map(({ key, label, icon: Icon, count }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors mr-1 ${
              tab === key
                ? 'border-accent-blue text-accent-blue'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <Icon size={11} />
            {label}
            {count !== null && (
              <span className={`ml-1 text-xs font-bold ${tab === key ? 'text-accent-blue' : 'text-text-muted'}`}>
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'alerts' && (
          <div className="space-y-2">
            {filtered.length === 0 ? (
              <div className="text-center py-10 text-text-muted text-sm">No alerts match the current filter.</div>
            ) : (
              filtered.map(a => <AlertCard key={a.id} alert={a} onAck={onAck} />)
            )}
          </div>
        )}
        {tab === 'usb'   && <UsbActivityPanel   userId={pc.userId} />}
        {tab === 'vpn'   && <VpnActivityPanel   userId={pc.userId} />}
        {tab === 'email' && <EmailActivityPanel userId={pc.userId} />}
      </div>
    </div>
  )
}

/* ─── Page ──────────────────────────────────────────────────── */
export default function Alerts() {
  const [alerts, setAlerts]       = useState([])
  const [loading, setLoading]     = useState(true)
  const [filter, setFilter]       = useState('ALL')
  const [selected, setSelected]   = useState(null)

  const fetchAlerts = () => {
    api.get('/alerts?limit=500')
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

  // Group by user_id — unchanged logic
  const grouped = alerts.reduce((acc, a) => {
    const key = a.user_id
    if (!acc[key]) acc[key] = { userId: key, hostname: parseHostname(a.message), alerts: [] }
    acc[key].alerts.push(a)
    if (!acc[key].hostname) acc[key].hostname = parseHostname(a.message)
    return acc
  }, {})

  const pcs = Object.values(grouped).sort((a, b) => {
    const order = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
    const top   = (g) => order.findIndex(b => g.alerts.some(a => a.risk_band === b))
    return top(a) - top(b)
  })

  // Auto-select first endpoint
  useEffect(() => {
    if (pcs.length && !selected) setSelected(pcs[0].userId)
  }, [pcs.length])

  const counts = {
    ALL:      alerts.length,
    CRITICAL: alerts.filter(a => a.risk_band === 'CRITICAL').length,
    HIGH:     alerts.filter(a => a.risk_band === 'HIGH').length,
    MEDIUM:   alerts.filter(a => a.risk_band === 'MEDIUM').length,
  }

  const selectedPc = pcs.find(p => p.userId === selected)

  return (
    <AppLayout title="Alert Inbox" subtitle="Real-time threat notifications" onRefresh={fetchAlerts} loading={loading} fullHeight>
      <div className="flex flex-col h-full">

        {/* ── Top bar ── */}
        <div className="shrink-0 px-5 py-3 border-b border-border bg-bg-800 flex items-center gap-4 flex-wrap">
          {/* Title */}
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} className="text-risk-high" />
            <span className="font-bold text-text-primary text-sm">Active Alerts</span>
            <span className="text-xs text-text-muted">
              · {pcs.length} endpoint{pcs.length !== 1 ? 's' : ''}
            </span>
          </div>

          {/* Severity count chips */}
          <div className="flex items-center gap-2">
            {[
              { key: 'CRITICAL', color: '#ef4444' },
              { key: 'HIGH',     color: '#f97316' },
              { key: 'MEDIUM',   color: '#eab308' },
            ].map(({ key, color }) => counts[key] ? (
              <span key={key} className="flex items-center gap-1 text-xs font-semibold text-text-secondary">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                {counts[key]} {key}
              </span>
            ) : null)}
          </div>

          {/* Spacer */}
          <div className="flex-1" />

          {/* Filter pills */}
          <div className="flex items-center gap-1 bg-bg-900 border border-border rounded-lg p-0.5">
            {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM'].map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  filter === f
                    ? 'bg-accent-blue text-white shadow-sm'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                {f === 'ALL' ? `All (${counts.ALL})` : `${f} (${counts[f]})`}
              </button>
            ))}
          </div>

          {/* Refresh */}
          <button
            onClick={fetchAlerts}
            className="p-1.5 rounded-md hover:bg-bg-700 text-text-muted hover:text-text-primary transition-colors"
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>

        {/* ── Body ── */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-text-muted text-sm">Loading alerts…</div>
        ) : pcs.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-text-muted">
            <span className="text-5xl">🛡️</span>
            <p className="font-semibold text-text-primary">No active alerts</p>
            <p className="text-sm">All endpoints are clear.</p>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0">

            {/* ── Left: endpoint list ── */}
            <div className="w-64 shrink-0 border-r border-border bg-bg-900 flex flex-col overflow-y-auto">
              <div className="px-3 py-2.5 border-b border-border">
                <p className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  Endpoints ({pcs.length})
                </p>
              </div>
              <div className="flex-1 py-1">
                {pcs.map(pc => {
                  const topBand = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].find(b => pc.alerts.some(a => a.risk_band === b)) || 'LOW'
                  const sty     = SEVERITY_STYLE[topBand]
                  const isActive = selected === pc.userId
                  const visibleAlerts = filter === 'ALL' ? pc.alerts : pc.alerts.filter(a => a.risk_band === filter)

                  return (
                    <button
                      key={pc.userId}
                      onClick={() => setSelected(pc.userId)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors border-l-2 ${
                        isActive
                          ? 'bg-bg-800 border-accent-blue'
                          : 'border-transparent hover:bg-bg-800/60'
                      }`}
                    >
                      {/* Severity dot */}
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: sty.dot }} />

                      {/* Identity */}
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs font-semibold truncate ${isActive ? 'text-text-primary' : 'text-text-secondary'}`}>
                          {pc.userId}
                        </p>
                        {pc.hostname && (
                          <p className="text-xs text-text-muted truncate">{pc.hostname}</p>
                        )}
                      </div>

                      {/* Alert count badge */}
                      <span className={`text-xs font-bold px-1.5 py-0.5 rounded border shrink-0 ${sty.badge}`}>
                        {visibleAlerts.length}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* ── Right: detail pane ── */}
            <div className="flex-1 min-w-0 flex flex-col bg-bg-800 overflow-hidden">
              {selectedPc ? (
                <DetailPane pc={selectedPc} onAck={onAck} filter={filter} />
              ) : (
                <div className="flex-1 flex items-center justify-center text-text-muted text-sm">
                  Select an endpoint
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
