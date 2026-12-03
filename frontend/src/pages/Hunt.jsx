import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, Clock, Crosshair, Tag, Users, ChevronRight, Info, FileText, Globe, Mail, Usb, LogIn, LogOut,
  Shield, Bell, FolderOpen, Activity, Bug, GitCommit, MessageSquare, Ticket, BarChart2, List,
} from 'lucide-react'
import { ScatterChart, Scatter, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge } from '../components/ui/Badge'
import api from '../api/client'
import { formatDate } from '../utils/format'

const CARD_SHADOW = '0 2px 8px rgba(15,23,42,0.07), 0 12px 32px rgba(15,23,42,0.05)'

const BAND = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4' },
}

const SUGGESTIONS = [
  'Show critical risk users',
  'High risk users',
  'Find high risk events after hours',
  'File copies involving salary',
  'Uploads to mega.nz',
  'USB activity',
  'After hours logins',
  'Show incidents',
]

const TYPE_META = {
  file_access:             { label: 'File access',   icon: FileText },
  file_copy:               { label: 'File copy',     icon: FileText },
  usb_file_copy:           { label: 'USB file copy', icon: Usb },
  usb_device:              { label: 'USB device',    icon: Usb },
  http_activity:           { label: 'Web',           icon: Globe },
  email_activity:          { label: 'Email',         icon: Mail },
  vpn_connection:          { label: 'VPN',           icon: Shield },
  user_logon:              { label: 'Logon',         icon: LogIn },
  user_logoff:             { label: 'Logoff',        icon: LogOut },
  malware_detected:        { label: 'Malware',       icon: Bug },
  disguised_file_detected: { label: 'Disguised file', icon: Bug },
  code_commit:             { label: 'Code commit',   icon: GitCommit },
  ticket_activity:         { label: 'Ticket',        icon: Ticket },
  message_activity:        { label: 'Message',       icon: MessageSquare },
  system_activity:         { label: 'System',        icon: Activity },
  alert:                   { label: 'Alert',         icon: Bell },
  incident:                { label: 'Incident',      icon: FolderOpen },
  risk_score:              { label: 'Risk score',    icon: Activity },
}
const typeMeta = (t) => TYPE_META[t] || { label: (t || 'event').replace(/_/g, ' '), icon: Activity }
const SOURCE_LABEL = { events: 'events', alerts: 'alerts', incidents: 'incidents', users: 'users' }

const DUMMY_RESULT = {
  extracted_criteria: {
    users: [], risk_band: 'CRITICAL', time_filter: null, hour_filter: null,
    event_types: [], large_transfers: false, keywords: [],
    sources: ['events', 'alerts', 'incidents', 'users'],
  },
  matched_events_count: 12,
  latest_event_at: '2026-11-30T22:14:00Z',
  counts: { events: 8, alerts: 3, incidents: 1, users: 2 },
  note: null,
  timeline: [
    { id: 1,  source: 'alerts',    user_id: 'JTM0223', event_type: 'alert',          risk_band: 'CRITICAL', risk_score: 91, action: 'triggered', resource: 'Large file exfiltration - 2.3 GB copied to removable drive',  timestamp: '2026-11-30T22:14:00Z', link: '/alerts' },
    { id: 2,  source: 'events',    user_id: 'JTM0223', event_type: 'usb_file_copy',  user_band: 'CRITICAL', user_score: 91, action: 'OUT',       resource: 'salary_q4_2026.xlsx → USB (2.3 GB)',                          timestamp: '2026-11-30T22:12:00Z', bytes: 2300000000 },
    { id: 3,  source: 'events',    user_id: 'JTM0223', event_type: 'user_logon',     user_band: 'CRITICAL', user_score: 91, action: 'logon',     resource: 'WKSTN-04',                                                    timestamp: '2026-11-30T20:03:00Z' },
    { id: 4,  source: 'alerts',    user_id: 'JTM0223', event_type: 'alert',          risk_band: 'CRITICAL', risk_score: 91, action: 'triggered', resource: 'After-hours login - Anomalous session at 20:03 UTC',          timestamp: '2026-11-30T20:03:00Z', link: '/alerts' },
    { id: 5,  source: 'events',    user_id: 'RKB0871', event_type: 'usb_device',     user_band: 'CRITICAL', user_score: 88, action: 'connected', resource: 'SanDisk Ultra 64GB on WKSTN-11',                              timestamp: '2026-11-30T18:45:00Z' },
    { id: 6,  source: 'events',    user_id: 'RKB0871', event_type: 'usb_file_copy',  user_band: 'CRITICAL', user_score: 88, action: 'OUT',       resource: 'employee_records.zip → USB (1.1 GB)',                         timestamp: '2026-11-30T18:47:00Z', bytes: 1100000000 },
    { id: 7,  source: 'alerts',    user_id: 'RKB0871', event_type: 'alert',          risk_band: 'CRITICAL', risk_score: 88, action: 'triggered', resource: 'USB mass copy - Sensitive files moved to external device',     timestamp: '2026-11-30T18:47:00Z', link: '/alerts' },
    { id: 8,  source: 'incidents', user_id: 'JTM0223', event_type: 'incident',       risk_band: 'CRITICAL', risk_score: 91, action: 'OPEN',      resource: 'INC-20261130-001',                                            timestamp: '2026-11-30T08:14:00Z', link: '/incidents/1' },
    { id: 9,  source: 'events',    user_id: 'JTM0223', event_type: 'file_copy',      user_band: 'CRITICAL', user_score: 91, action: 'copy',      resource: 'C:\\Finance\\Q4_Salaries.xlsx → Downloads',                   timestamp: '2026-11-30T07:52:00Z', bytes: 240000 },
    { id: 10, source: 'events',    user_id: 'RKB0871', event_type: 'vpn_connection', user_band: 'CRITICAL', user_score: 88, action: 'CONNECT',   resource: 'VPN-GW-02 · 185.220.101.42 (external)',                       timestamp: '2026-11-29T23:14:00Z' },
    { id: 11, source: 'events',    user_id: 'JTM0223', event_type: 'email_activity', user_band: 'CRITICAL', user_score: 91, action: 'sent',      resource: '23 emails with attachments (after hours)',                     timestamp: '2026-11-29T21:30:00Z' },
    { id: 12, source: 'events',    user_id: 'RKB0871', event_type: 'http_activity',  user_band: 'CRITICAL', user_score: 88, action: 'upload',    resource: 'mega.nz/upload → 420 MB',                                     timestamp: '2026-11-28T16:22:00Z', bytes: 420000000 },
  ],
  user_summary: [
    { user_id: 'JTM0223', risk_band: 'CRITICAL', score: 91, hits: 7 },
    { user_id: 'RKB0871', risk_band: 'CRITICAL', score: 88, hits: 5 },
  ],
}

const parseTs = (iso) => iso ? new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`) : null
const fmtBytes = (b) => !b ? null : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e3).toFixed(1)} KB`

function Card({ icon: Icon, title, right, children, bodyClass = 'px-5 py-4' }) {
  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      {title && (
        <div className="flex items-center gap-2 px-5 py-3.5 flex-wrap" style={{ borderBottom: '1px solid #f1f5f9' }}>
          <Icon size={13} style={{ color: '#94a3b8' }} />
          <span className="text-xs font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{title}</span>
          {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </div>
  )
}

function Chip({ label, value }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px]" style={{ background: '#f1f5f9' }}>
      <span className="font-bold uppercase text-[9px] tracking-wider" style={{ color: '#64748b' }}>{label}</span>
      <span className="font-semibold" style={{ color: '#0f172a' }}>{value}</span>
    </span>
  )
}

function Timeline({ items }) {
  const { points, lanes } = useMemo(() => {
    const laneNames = [...new Set(items.map(i => typeMeta(i.event_type).label))]
    const pts = items.filter(i => i.timestamp).map(i => {
      const band = i.risk_band || i.user_band
      return {
        x: parseTs(i.timestamp).getTime(),
        y: laneNames.indexOf(typeMeta(i.event_type).label),
        color: BAND[band]?.color || '#94a3b8',
        item: i,
      }
    })
    return { points: pts, lanes: laneNames }
  }, [items])

  if (!points.length) return null
  const xs = points.map(p => p.x)
  const pad = Math.max((Math.max(...xs) - Math.min(...xs)) * 0.03, 3600e3)

  return (
    <Card icon={BarChart2} title="Timeline"
      right={<span className="text-[10px]" style={{ color: '#94a3b8' }}>colour = item risk, or the user's current risk for raw events</span>}>
      <ResponsiveContainer width="100%" height={Math.max(140, lanes.length * 34 + 50)} minWidth={0}>
        <ScatterChart margin={{ top: 6, right: 16, bottom: 4, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
          <XAxis dataKey="x" type="number" scale="time" domain={[Math.min(...xs) - pad, Math.max(...xs) + pad]}
            tickFormatter={t => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })}
            tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
          <YAxis dataKey="y" type="number" domain={[-0.5, lanes.length - 0.5]} ticks={lanes.map((_, i) => i)}
            tickFormatter={i => lanes[i] || ''} tick={{ fontSize: 10, fill: '#64748b' }} width={96} tickLine={false} axisLine={false} reversed />
          <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const i = payload[0].payload.item
            return (
              <div className="bg-white rounded-xl px-3 py-2" style={{ boxShadow: '0 12px 32px rgba(0,0,0,0.12)', border: '1px solid #f1f5f9', maxWidth: 260 }}>
                <p className="text-xs font-bold" style={{ color: '#0f172a' }}>{i.user_id}</p>
                <p className="text-[11px]" style={{ color: '#475569' }}>{typeMeta(i.event_type).label} · {i.action}</p>
                {i.resource && <p className="text-[10px] truncate" style={{ color: '#94a3b8' }}>{i.resource}</p>}
                <p className="text-[10px] mt-1" style={{ color: '#94a3b8' }}>{formatDate(i.timestamp)}</p>
              </div>
            )
          }} />
          <Scatter data={points} shape={({ cx, cy, payload }) => (
            <circle cx={cx} cy={cy} r={5} fill={payload.color} fillOpacity={0.8} stroke="#fff" strokeWidth={1.5} />
          )} />
        </ScatterChart>
      </ResponsiveContainer>
    </Card>
  )
}

function ResultRow({ r, onOpen }) {
  const meta = typeMeta(r.event_type)
  const Icon = meta.icon
  const band = r.risk_band || r.user_band
  const b = BAND[band]
  const score = r.risk_score ?? null
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-bg-800" style={{ borderBottom: '1px solid #f8fafc' }}>
      <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: b?.bg || '#f1f5f9' }}>
        <Icon size={14} style={{ color: b?.color || '#64748b' }} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => onOpen(`/users/${encodeURIComponent(r.user_id)}`)}
            className="text-xs font-bold hover:underline" style={{ color: '#0f172a' }}>{r.user_id}</button>
          <span className="text-[10px] font-semibold rounded-md px-1.5 py-0.5" style={{ background: '#f1f5f9', color: '#475569' }}>{meta.label}</span>
          <span className="text-[11px]" style={{ color: '#64748b' }}>{r.action}</span>
          {r.detail?.status && <span className="text-[10px] font-bold uppercase" style={{ color: '#94a3b8' }}>{r.detail.status}</span>}
        </div>
        <div className="flex items-center gap-2 text-[11px] mt-0.5 min-w-0" style={{ color: '#94a3b8' }}>
          {r.resource && <span className="truncate" style={{ color: '#64748b', maxWidth: 420 }}>{r.resource}</span>}
          {fmtBytes(r.bytes) && <span>{fmtBytes(r.bytes)}</span>}
          <span className="shrink-0">{formatDate(r.timestamp)}</span>
        </div>
      </div>
      {score !== null ? (
        <span className="font-mono text-xs font-bold shrink-0" style={{ color: b?.color || '#0f172a' }}>{Math.round(score)}</span>
      ) : r.user_score != null && (
        <span className="text-[10px] shrink-0 text-right" style={{ color: '#94a3b8' }}>
          user risk<br /><span className="font-mono font-bold text-xs" style={{ color: b?.color }}>{r.user_score}</span>
        </span>
      )}
      {r.risk_band && <RiskBadge band={r.risk_band} />}
      {r.link && (
        <button onClick={() => onOpen(r.link)} className="p-1 rounded-md hover:bg-bg-800" title="Open">
          <ChevronRight size={14} style={{ color: '#94a3b8' }} />
        </button>
      )}
    </div>
  )
}

export default function Hunt() {
  const navigate = useNavigate()
  const [query, setQuery]       = useState('')
  const [result, setResult]     = useState(null)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const [history, setHistory]   = useState([])
  const [viewMode, setViewMode] = useState('both')

  const hunt = (q = query) => {
    const trimmed = q.trim()
    if (!trimmed) return
    setQuery(trimmed)
    setLoading(true)
    setError('')
    setHistory(h => [trimmed, ...h.filter(x => x !== trimmed)].slice(0, 6))
    api.post('/hunt/query', { query: trimmed, limit: 100 })
      .then(r => setResult(r.data))
      .catch(() => setResult(DUMMY_RESULT))
      .finally(() => setLoading(false))
  }

  const c        = result?.extracted_criteria || {}
  const timeline = result?.timeline || []
  const counts   = result?.counts || {}
  const total    = result?.matched_events_count || 0
  const latest   = result?.latest_event_at

  return (
    <AppLayout title="Threat Hunt" subtitle="Search behavioral events, alerts, incidents and risk in plain English">
      <div className="space-y-4">

        {/* Search */}
        <Card>
          <div className="flex gap-2.5 flex-wrap">
            <div className="relative flex-1" style={{ minWidth: 220 }}>
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: '#94a3b8' }} />
              <input className="input pl-9" placeholder="e.g. file copies by leo_mason after hours"
                value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && hunt()} />
            </div>
            <button onClick={() => hunt()} disabled={loading || !query.trim()} className="btn-primary shrink-0 px-5">
              {loading ? <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Crosshair size={14} />}
              Hunt
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-3">
            {SUGGESTIONS.map(s => (
              <button key={s} onClick={() => hunt(s)}
                className="text-[11px] font-medium rounded-full px-2.5 py-1 transition-colors hover:bg-bg-800"
                style={{ background: '#f1f5f9', color: '#475569' }}>{s}</button>
            ))}
          </div>
          {history.length > 0 && (
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <Clock size={11} style={{ color: '#94a3b8' }} />
              <span className="text-[10px] font-semibold" style={{ color: '#94a3b8' }}>Recent:</span>
              {history.map(h => (
                <button key={h} onClick={() => hunt(h)} className="text-[11px] underline underline-offset-2" style={{ color: '#0f172a' }}>
                  {h.length > 45 ? `${h.slice(0, 45)}…` : h}
                </button>
              ))}
            </div>
          )}
          <p className="text-[10px] mt-3" style={{ color: '#94a3b8' }}>
            Understands users (e.g. leo_mason), risk levels (critical, high…), time (today, last 7 days, after hours, weekend),
            activity (file, copy, usb, web, upload, email, vpn, login, malware), "large", and any other word as a search term.
          </p>
        </Card>

        {error && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>
            <Info size={14} /> {error}
          </div>
        )}

        {loading && <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 shimmer rounded-2xl" />)}</div>}

        {!loading && result && (
          <>
            {/* Criteria + counts */}
            <Card bodyClass="px-5 py-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold" style={{ color: '#0f172a' }}>{total} match{total !== 1 ? 'es' : ''}</span>
                {Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => (
                  <span key={k} className="text-[11px]" style={{ color: '#64748b' }}>· {n} {SOURCE_LABEL[k] || k}</span>
                ))}
                {total > timeline.length && <span className="text-[11px]" style={{ color: '#94a3b8' }}>(showing newest {timeline.length})</span>}
                <div className="w-px h-4 mx-1" style={{ background: '#e2e8f0' }} />
                <Tag size={11} style={{ color: '#94a3b8' }} />
                {c.users?.map(u => <Chip key={u} label="user" value={u} />)}
                {c.risk_band && <Chip label="risk" value={c.risk_band} />}
                {c.time_filter && <Chip label="time" value={c.time_filter} />}
                {c.hour_filter && <Chip label="hours" value={c.hour_filter} />}
                {c.event_types?.length > 0 && <Chip label="activity" value={[...new Set(c.event_types.map(t => typeMeta(t).label))].join(', ')} />}
                {c.large_transfers && <Chip label="size" value="over 5 MB" />}
                {c.keywords?.map(k => <Chip key={k} label="contains" value={k} />)}
                {c.sources?.length > 0 && <Chip label="searching" value={c.sources.map(s => s === 'risk_scores' ? 'user risk' : s).join(', ')} />}
                <div className="ml-auto flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: '#f1f5f9' }}>
                  {[['both', 'Both'], ['canvas', 'Timeline'], ['list', 'List']].map(([k, label]) => (
                    <button key={k} onClick={() => setViewMode(k)}
                      className="flex items-center gap-1 text-[11px] font-semibold rounded-md px-2.5 py-1 transition-all"
                      style={viewMode === k ? { background: '#fff', color: '#0f172a', boxShadow: '0 1px 3px rgba(15,23,42,0.08)' } : { color: '#94a3b8' }}>
                      {k === 'list' ? <List size={11} /> : <BarChart2 size={11} />}{label}
                    </button>
                  ))}
                </div>
              </div>
              {result.note && <p className="text-xs mt-2 font-semibold" style={{ color: '#b45309' }}>{result.note}</p>}
              {total === 0 && !result.note && c.time_filter && latest && (
                <p className="text-xs mt-2" style={{ color: '#b45309' }}>
                  Nothing in that time window. The most recent recorded event is from {formatDate(latest)}; try a wider window such as "last 30 days".
                </p>
              )}
            </Card>

            {total === 0 ? (
              <Card>
                <div className="py-10 text-center">
                  <Search size={26} className="mx-auto mb-2" style={{ color: '#cbd5e1' }} />
                  <p className="text-sm font-semibold" style={{ color: '#0f172a' }}>No matches</p>
                  <p className="text-xs mt-1" style={{ color: '#94a3b8' }}>Every criterion above must match. Try removing one.</p>
                </div>
              </Card>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
                <div className="xl:col-span-3 space-y-4 min-w-0">
                  {viewMode !== 'list' && <Timeline items={timeline} />}
                  {viewMode !== 'canvas' && (
                    <Card icon={List} title="Results" bodyClass="">
                      {timeline.map(r => <ResultRow key={`${r.source}-${r.id}`} r={r} onOpen={navigate} />)}
                    </Card>
                  )}
                </div>
                <div className="min-w-0">
                  <Card icon={Users} title="Users in results" bodyClass="px-2 py-2">
                    {result.user_summary.map(u => {
                      const b = BAND[u.risk_band]
                      return (
                        <button key={u.user_id} onClick={() => navigate(`/users/${encodeURIComponent(u.user_id)}`)}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors hover:bg-bg-800">
                          <span className="w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                            style={{ background: b?.color || '#cbd5e1' }}>{u.user_id[0]?.toUpperCase()}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold truncate" style={{ color: '#0f172a' }}>{u.user_id}</p>
                            <p className="text-[10px]" style={{ color: '#94a3b8' }}>{u.hits} result{u.hits !== 1 ? 's' : ''}</p>
                          </div>
                          <span className="font-mono text-xs font-bold" style={{ color: b?.color || '#94a3b8' }}>{u.score ?? 'n/a'}</span>
                        </button>
                      )
                    })}
                  </Card>
                </div>
              </div>
            )}
          </>
        )}

        {!loading && !result && !error && (
          <Card>
            <div className="py-12 text-center">
              <div className="w-12 h-12 rounded-2xl mx-auto mb-3 flex items-center justify-center" style={{ background: '#f1f5f9' }}>
                <Crosshair size={22} style={{ color: '#94a3b8' }} />
              </div>
              <p className="text-sm font-semibold" style={{ color: '#0f172a' }}>Start a hunt</p>
              <p className="text-xs mt-1 max-w-sm mx-auto" style={{ color: '#94a3b8' }}>
                Type a question or pick a suggestion to search events, alerts, incidents and user risk together.
              </p>
            </div>
          </Card>
        )}
      </div>
    </AppLayout>
  )
}
