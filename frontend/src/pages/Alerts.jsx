import { useState, useEffect } from 'react'
import { ChevronDown, ChevronUp, Check, Monitor, Usb, FileUp, FileDown, Clock, Shield, Wifi, WifiOff, Globe, Mail } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import { RiskBadge, StatusBadge } from '../components/ui/Badge'
import EmptyState from '../components/ui/EmptyState'
import { SkeletonCard } from '../components/ui/Skeleton'
import api from '../api/client'
import { formatDate } from '../utils/format'

const utcDate = (iso) => iso ? new Date((!iso.endsWith('Z') && !iso.match(/[+-]\d{2}:\d{2}$/) ? iso + 'Z' : iso)) : null

// Parse hostname from alert message e.g. "... on WIN-MOUEED. Signal..."
function parseHostname(message = '') {
  const m = message.match(/ on ([^\s.]+)\./)
  return m ? m[1] : null
}

// Parse event label from message prefix
function parseEventLabel(message = '') {
  const m = message.match(/^([^—]+)—/)
  return m ? m[1].trim() : null
}

const EMAIL_BADGE = {
  sent:   { label: 'Email Already Sent', cls: 'text-green-400 bg-green-400/10 border-green-400/20' },
  failed: { label: 'Email Not Sent',     cls: 'text-text-muted bg-bg-900 border-border' },
}

function AlertCard({ alert, onAck }) {
  const [expanded, setExpanded] = useState(false)
  const [explain, setExplain] = useState(null)
  const [acking, setAcking] = useState(false)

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

  const eventLabel = parseEventLabel(alert.message)
  const cleanMessage = alert.message
    ? alert.message.replace(/^\[BTI Alert\]\s*/i, '')
    : ''

  return (
    <div className="overflow-hidden border border-border rounded-lg bg-bg-800">
      <div className="flex items-start gap-3 p-3">
        <div className={`w-1 self-stretch rounded-full shrink-0 ${
          alert.risk_band === 'CRITICAL' ? 'bg-risk-critical' :
          alert.risk_band === 'HIGH'     ? 'bg-risk-high' :
          alert.risk_band === 'MEDIUM'   ? 'bg-risk-medium' : 'bg-risk-low'
        }`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <RiskBadge band={alert.risk_band} />
            <StatusBadge status={alert.status} />
            {EMAIL_BADGE[alert.email_status] && (
              <span className={`flex items-center gap-1 text-xs font-medium border rounded px-1.5 py-0.5 ${EMAIL_BADGE[alert.email_status].cls}`}>
                <Mail size={10}/> {EMAIL_BADGE[alert.email_status].label}
              </span>
            )}
            <span className="text-xs text-text-muted ml-auto">{formatDate(alert.created_at)}</span>
          </div>
          {eventLabel && (
            <p className="text-sm font-medium text-text-primary mt-1">{eventLabel}</p>
          )}
          <p className="text-xs text-text-muted mt-0.5 line-clamp-1">
            {eventLabel ? cleanMessage.replace(eventLabel, '').replace(/^[—\s]+/, '') : cleanMessage}
          </p>
          {expanded && explain && (
            <div className="mt-2 p-2 rounded-lg bg-bg-900 border border-border text-xs space-y-1 animate-fade-in">
              <p className="text-text-secondary font-medium">Top Risk Drivers:</p>
              {(explain.top_features || []).slice(0,4).map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className={f.direction === 'increased_risk' ? 'text-risk-critical' : 'text-risk-low'}>
                    {f.direction === 'increased_risk' ? '↑' : '↓'}
                  </span>
                  <span className="text-text-secondary capitalize">{f.feature?.replace(/_/g,' ')}</span>
                  <span className="text-text-muted">SHAP: {f.shap_value?.toFixed(3)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={loadExplain} className="btn-ghost p-1 text-xs">
            {expanded ? <ChevronUp size={13}/> : <ChevronDown size={13}/>}
          </button>
          <button onClick={ack} disabled={acking} className="btn-secondary p-1">
            <Check size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}

function formatBytes(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes/1024).toFixed(1)} KB`
  return `${(bytes/1024/1024).toFixed(1)} MB`
}

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'

function UsbActivityPanel({ userId }) {
  const [sessions, setSessions] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true

    const fetchAll = () =>
      api.get(`/usb/activity/${userId}`)
        .then(r => { if (alive) { setSessions(r.data || []); setLoading(false) } })
        .catch(() => { if (alive) { setSessions([]); setLoading(false) } })

    fetchAll()

    // SSE — backend pushes instantly on every USB event
    const token = localStorage.getItem('bti_token')
    const url = `${API_BASE}/usb/stream/${userId}${token ? `?token=${token}` : ''}`
    const es = new EventSource(url)
    es.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data)
        if (d.type !== 'connected') fetchAll()
      } catch {}
    }
    es.onerror = () => {}  // browser auto-reconnects

    return () => { alive = false; es.close() }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-2 text-center">Loading USB activity...</p>
  if (!sessions || sessions.length === 0)
    return <p className="text-xs text-text-muted py-2 text-center">No USB activity recorded yet.</p>

  return (
    <div className="space-y-3">
      {sessions.map((session, i) => (
        <div key={i} className="border border-border rounded-lg overflow-hidden bg-bg-900">
          {/* Session header */}
          <div className="flex items-center gap-3 px-3 py-2 bg-bg-800 border-b border-border">
            <Usb size={14} className="text-accent-blue shrink-0" />
            <span className="text-sm font-medium text-text-primary">{session.device_name}</span>
            <span className="text-xs text-text-muted ml-auto">Drive: {session.drive}</span>
          </div>
          {/* Timeline */}
          <div className="px-3 py-2 space-y-1.5">
            {/* Insert event */}
            <div className="flex items-center gap-2 text-xs">
              <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
              <span className="text-green-400 font-medium">USB Inserted</span>
              <span className="text-text-muted ml-auto flex items-center gap-1">
                <Clock size={10}/>{utcDate(session.inserted_at)?.toLocaleTimeString()}
              </span>
            </div>

            {/* File copy events */}
            {session.files.length > 0 ? (
              <div className="ml-3 border-l border-border pl-3 space-y-1">
                {session.files.map((f, fi) => (
                  <div key={fi} className="flex items-start gap-2 text-xs py-0.5">
                    {f.direction === 'OUT'
                      ? <FileUp size={11} className="text-risk-high shrink-0 mt-0.5" />
                      : <FileDown size={11} className="text-accent-blue shrink-0 mt-0.5" />
                    }
                    <div className="flex-1 min-w-0">
                      <span className={`font-medium ${f.direction === 'OUT' ? 'text-risk-high' : 'text-accent-blue'}`}>
                        {f.direction === 'OUT' ? '↑ Copied TO USB' : '↓ Removed FROM USB'}:&nbsp;
                      </span>
                      <span className="text-text-primary break-all">{f.file_name}</span>
                      {f.file_size_bytes > 0 && (
                        <span className="text-text-muted ml-1">({formatBytes(f.file_size_bytes)})</span>
                      )}
                    </div>
                    <span className="text-text-muted shrink-0">{utcDate(f.timestamp)?.toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-muted ml-3 pl-3 border-l border-border">No file transfers recorded</p>
            )}

            {/* Eject event */}
            {session.ejected_at ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                <span className="text-red-400 font-medium">USB Ejected</span>
                <span className="text-text-muted ml-auto flex items-center gap-1">
                  <Clock size={10}/>{utcDate(session.ejected_at)?.toLocaleTimeString()}
                </span>
              </div>
            ) : (Date.now() - (utcDate(session.inserted_at)?.getTime() ?? 0) > 6 * 60 * 60 * 1000) ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-gray-500 shrink-0" />
                <span className="text-text-muted font-medium">Session Ended (agent was offline)</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse shrink-0" />
                <span className="text-yellow-400 font-medium">USB Still Connected</span>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function EmailActivityPanel({ userId }) {
  const [events, setEvents] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api.get(`/connectors/gmail/activity/${userId}`)
      .then(r => { if (alive) { setEvents(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setEvents([]); setLoading(false) } })
    return () => { alive = false }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-2 text-center">Loading email activity...</p>
  if (!events || events.length === 0)
    return <p className="text-xs text-text-muted py-2 text-center">No email activity recorded yet.</p>

  return (
    <div className="space-y-2">
      {events.filter(ev => ev.emails_sent > 0).map((ev) => {
        const afterHrs = ev.emails_after_hours > 0
        return (
          <div key={ev.id} className="border border-border rounded-lg bg-bg-900 px-3 py-2.5 flex items-center gap-3">
            <Mail size={13} className="text-accent-blue shrink-0" />
            <div className="flex-1 min-w-0">
              <span className="text-xs font-semibold text-text-primary">{ev.emails_sent} sent</span>
              {ev.emails_after_hours > 0 && (
                <span className="ml-2 text-xs text-risk-high font-medium">⚠️ {ev.emails_after_hours} after hours</span>
              )}
              {ev.avg_attachments > 0 && (
                <span className="ml-2 text-xs text-text-muted">{ev.avg_attachments} avg attachments</span>
              )}
            </div>
            <span className="text-xs text-text-muted shrink-0 flex items-center gap-1">
              <Clock size={10} />
              {ev.timestamp ? utcDate(ev.timestamp)?.toLocaleTimeString() : '—'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function VpnActivityPanel({ userId }) {
  const [events, setEvents] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api.get(`/connectors/vpn/activity/${userId}`)
      .then(r => { if (alive) { setEvents(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setEvents([]); setLoading(false) } })
    return () => { alive = false }
  }, [userId])

  if (loading) return <p className="text-xs text-text-muted py-2 text-center">Loading VPN activity...</p>
  if (!events || events.length === 0)
    return <p className="text-xs text-text-muted py-2 text-center">No VPN activity recorded yet.</p>

  return (
    <div className="space-y-2">
      {events.map((ev) => {
        const isConnect = ev.action === 'CONNECT'
        return (
          <div key={ev.id} className="border border-border rounded-lg overflow-hidden bg-bg-900">
            <div className="flex items-center gap-3 px-3 py-2.5">
              {/* Connect / Disconnect dot */}
              <span className={`w-2 h-2 rounded-full shrink-0 ${isConnect ? 'bg-green-500' : 'bg-red-500'}`} />

              {/* Action */}
              <span className={`text-xs font-semibold w-20 shrink-0 ${isConnect ? 'text-green-400' : 'text-red-400'}`}>
                {isConnect ? 'Connected' : 'Disconnected'}
              </span>

              {/* Gateway */}
              <div className="flex items-center gap-1 flex-1 min-w-0">
                {isConnect
                  ? <Wifi size={11} className="text-accent-blue shrink-0" />
                  : <WifiOff size={11} className="text-text-muted shrink-0" />
                }
                <span className="text-xs text-text-primary truncate">{ev.gateway || 'VPN'}</span>
              </div>

              {/* IP */}
              {ev.client_ip && ev.client_ip !== 'browser-extension' && (
                <div className="flex items-center gap-1 shrink-0">
                  <Globe size={10} className={ev.external ? 'text-risk-high' : 'text-text-muted'} />
                  <span className={`text-xs font-mono ${ev.external ? 'text-risk-high' : 'text-text-muted'}`}>
                    {ev.client_ip}
                  </span>
                  {ev.external && (
                    <span className="text-xs bg-risk-high/10 text-risk-high border border-risk-high/20 rounded px-1 font-semibold">
                      External
                    </span>
                  )}
                </div>
              )}

              {/* Time */}
              <span className="text-xs text-text-muted shrink-0 flex items-center gap-1 ml-2">
                <Clock size={10} />
                {ev.timestamp ? utcDate(ev.timestamp)?.toLocaleTimeString() : '—'}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function PCCard({ pcName, userId, alerts, onAck, filter }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState('alerts')  // 'alerts' | 'usb' | 'vpn' | 'email'

  const filtered = filter === 'ALL' ? alerts : alerts.filter(a => a.risk_band === filter)
  const topBand = ['CRITICAL','HIGH','MEDIUM','LOW'].find(b => alerts.some(a => a.risk_band === b)) || 'LOW'
  const bandColor = topBand === 'CRITICAL' ? 'text-risk-critical border-risk-critical' :
                    topBand === 'HIGH'     ? 'text-risk-high border-risk-high' :
                    topBand === 'MEDIUM'   ? 'text-risk-medium border-risk-medium' :
                                            'text-risk-low border-risk-low'

  return (
    <div className={`border rounded-xl overflow-hidden transition-all ${
      open ? 'border-accent-blue' : 'border-border'
    } bg-bg-800`}>
      {/* PC Header — click to expand */}
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-4 p-4 text-left hover:bg-bg-700 transition-colors"
      >
        <div className={`p-2 rounded-lg border ${bandColor} bg-bg-900`}>
          <Monitor size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-text-primary text-sm">{userId}</p>
          <p className="text-xs text-text-muted">{pcName ? `PC: ${pcName}` : 'Endpoint Agent'}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex gap-1">
            {['CRITICAL','HIGH','MEDIUM'].map(b => {
              const count = alerts.filter(a => a.risk_band === b).length
              if (!count) return null
              const cls = b === 'CRITICAL' ? 'bg-risk-critical' : b === 'HIGH' ? 'bg-risk-high' : 'bg-risk-medium'
              return (
                <span key={b} className={`${cls} text-white text-xs font-bold px-2 py-0.5 rounded-full`}>
                  {count}
                </span>
              )
            })}
          </div>
          <span className="text-xs text-text-muted">{alerts.length} total</span>
          {open ? <ChevronUp size={16} className="text-text-muted"/> : <ChevronDown size={16} className="text-text-muted"/>}
        </div>
      </button>

      {/* Expanded panel */}
      {open && (
        <div className="border-t border-border animate-fade-in">
          {/* Tab bar */}
          <div className="flex border-b border-border bg-bg-900">
            <button
              onClick={() => setTab('alerts')}
              className={`px-4 py-2 text-xs font-medium transition-colors border-b-2 ${
                tab === 'alerts' ? 'border-accent-blue text-accent-blue' : 'border-transparent text-text-muted hover:text-text-primary'
              }`}>
              Alerts ({alerts.length})
            </button>
            <button
              onClick={() => setTab('usb')}
              className={`px-4 py-2 text-xs font-medium transition-colors border-b-2 flex items-center gap-1.5 ${
                tab === 'usb' ? 'border-accent-blue text-accent-blue' : 'border-transparent text-text-muted hover:text-text-primary'
              }`}>
              <Usb size={11}/> USB Activity
            </button>
            <button
              onClick={() => setTab('vpn')}
              className={`px-4 py-2 text-xs font-medium transition-colors border-b-2 flex items-center gap-1.5 ${
                tab === 'vpn' ? 'border-accent-blue text-accent-blue' : 'border-transparent text-text-muted hover:text-text-primary'
              }`}>
              <Shield size={11}/> VPN Activity
            </button>
            <button
              onClick={() => setTab('email')}
              className={`px-4 py-2 text-xs font-medium transition-colors border-b-2 flex items-center gap-1.5 ${
                tab === 'email' ? 'border-accent-blue text-accent-blue' : 'border-transparent text-text-muted hover:text-text-primary'
              }`}>
              <Mail size={11}/> Email Activity
            </button>
          </div>

          <div className="p-3">
            {tab === 'alerts' && (
              <div className="space-y-2">
                {filtered.length === 0 ? (
                  <p className="text-xs text-text-muted text-center py-2">No alerts matching filter.</p>
                ) : (
                  filtered.map(a => <AlertCard key={a.id} alert={a} onAck={onAck} />)
                )}
              </div>
            )}
            {tab === 'usb'   && <UsbActivityPanel   userId={userId} />}
            {tab === 'vpn'   && <VpnActivityPanel   userId={userId} />}
            {tab === 'email' && <EmailActivityPanel userId={userId} />}
          </div>
        </div>
      )}
    </div>
  )
}

export default function Alerts() {
  const [alerts, setAlerts] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('ALL')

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

  // Group alerts by user_id (each user = one PC in this deployment)
  const grouped = alerts.reduce((acc, a) => {
    const key = a.user_id
    if (!acc[key]) acc[key] = { userId: key, hostname: parseHostname(a.message), alerts: [] }
    acc[key].alerts.push(a)
    // Pick up hostname from any alert that has it
    if (!acc[key].hostname) acc[key].hostname = parseHostname(a.message)
    return acc
  }, {})

  const pcs = Object.values(grouped).sort((a, b) => {
    const order = ['CRITICAL','HIGH','MEDIUM','LOW']
    const topBand = (g) => order.findIndex(b => g.alerts.some(a => a.risk_band === b))
    return topBand(a) - topBand(b)
  })

  const counts = {
    ALL: alerts.length,
    CRITICAL: alerts.filter(a => a.risk_band === 'CRITICAL').length,
    HIGH: alerts.filter(a => a.risk_band === 'HIGH').length,
    MEDIUM: alerts.filter(a => a.risk_band === 'MEDIUM').length,
  }

  return (
    <AppLayout title="Alert Inbox" subtitle="Real-time threat notifications" onRefresh={fetchAlerts} loading={loading}>
      <PageHeader
        title="Active Alerts"
        subtitle={`${pcs.length} endpoint${pcs.length !== 1 ? 's' : ''} · ${alerts.length} alert${alerts.length !== 1 ? 's' : ''}`}
        actions={
          <div className="flex flex-wrap gap-1.5 bg-bg-800 border border-border rounded-lg p-1">
            {['ALL','CRITICAL','HIGH','MEDIUM'].map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  filter === f ? 'bg-accent-blue text-white' : 'text-text-muted hover:text-text-primary'
                }`}>
                {f} {counts[f] !== undefined ? `(${counts[f]})` : ''}
              </button>
            ))}
          </div>
        }
      />
      {loading ? (
        <div className="space-y-3">{Array.from({length:3}).map((_,i) => <SkeletonCard key={i} />)}</div>
      ) : pcs.length === 0 ? (
        <EmptyState icon="🛡️" title="No alerts" message="No active alerts. All endpoints are clear." />
      ) : (
        <div className="space-y-3">
          {pcs.map(pc => (
            <PCCard
              key={pc.userId}
              pcName={pc.hostname}
              userId={pc.userId}
              alerts={pc.alerts}
              onAck={onAck}
              filter={filter}
            />
          ))}
        </div>
      )}
    </AppLayout>
  )
}
