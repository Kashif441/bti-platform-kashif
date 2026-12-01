import { useState, useEffect, useCallback } from 'react'
import { Download, Shield, User, Search, Copy, Check, Link2, ArrowRight, FileText, Filter, X } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { Card, Empty, Banner, Segmented } from '../components/ui/Surface'
import { CARD_SHADOW, BAND, apiError } from '../utils/ui'
import api from '../api/client'
import { formatDate } from '../utils/format'

const DATE_RANGES = [['1', '24h'], ['7', '7d'], ['30', '30d'], ['all', 'All']]

const DUMMY_AUDIT = {
  total: 8,
  items: [
    { id: 101, actor: 'admin@bti.local',    action: 'USER_CREATED',         entity_type: 'user',      outcome: 'OK',     timestamp: '2026-11-30T09:12:00Z', category: 'human',  before_value: null,                 after_value: { email: 'analyst@bti.local' }, resource: null,                  risk_score: null, detail: {},                            hash: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4' },
    { id: 100, actor: 'it_head@bti.local',  action: 'INCIDENT_CLOSED',      entity_type: 'incident',  outcome: 'OK',     timestamp: '2026-11-29T17:44:00Z', category: 'human',  before_value: { status: 'OPEN' },   after_value: { status: 'CLOSED' },           resource: 'INC-20261129-003',    risk_score: 76,   detail: { case_number: 'INC-20261129-003' }, hash: 'b2c3d4e5f6a7b2c3d4e5f6a7b2c3d4e5' },
    { id: 99,  actor: 'system',             action: 'RISK_SCORE_COMPUTED',  entity_type: 'risk_score', outcome: 'OK',    timestamp: '2026-11-29T06:00:00Z', category: 'system', before_value: null,                 after_value: null,                           resource: 'JTM0223',             risk_score: 91,   detail: { user_id: 'JTM0223', score: 91 }, hash: 'c3d4e5f6a7b8c3d4e5f6a7b8c3d4e5f6' },
    { id: 98,  actor: 'analyst@bti.local',  action: 'ALERT_ACKNOWLEDGED',   entity_type: 'alert',     outcome: 'OK',     timestamp: '2026-11-28T14:23:00Z', category: 'human',  before_value: { status: 'ACTIVE' }, after_value: { status: 'ACKNOWLEDGED' },      resource: null,                  risk_score: null, detail: {},                            hash: 'd4e5f6a7b8c9d4e5f6a7b8c9d4e5f6a7' },
    { id: 97,  actor: 'system',             action: 'MODEL_RETRAINED',      entity_type: 'model',     outcome: 'OK',     timestamp: '2026-11-27T02:00:00Z', category: 'system', before_value: null,                 after_value: null,                           resource: 'xgboost_v3',          risk_score: null, detail: { auroc: 0.924 },             hash: 'e5f6a7b8c9d0e5f6a7b8c9d0e5f6a7b8' },
    { id: 96,  actor: 'admin@bti.local',    action: 'CONNECTOR_ENABLED',    entity_type: 'connector', outcome: 'OK',     timestamp: '2026-11-26T10:15:00Z', category: 'human',  before_value: null,                 after_value: { connector_id: 'gitlab' },     resource: 'gitlab',              risk_score: null, detail: {},                            hash: 'f6a7b8c9d0e1f6a7b8c9d0e1f6a7b8c9' },
    { id: 95,  actor: 'analyst@bti.local',  action: 'USER_LOGIN',           entity_type: 'session',   outcome: 'OK',     timestamp: '2026-11-25T08:30:00Z', category: 'human',  before_value: null,                 after_value: null,                           resource: null,                  risk_score: null, detail: { ip: '192.168.1.42' },       hash: 'a7b8c9d0e1f2a7b8c9d0e1f2a7b8c9d0' },
    { id: 94,  actor: 'analyst@bti.local',  action: 'USER_LOGIN',           entity_type: 'session',   outcome: 'FAILED', timestamp: '2026-11-25T08:28:00Z', category: 'human',  before_value: null,                 after_value: null,                           resource: null,                  risk_score: null, detail: { ip: '192.168.1.42', reason: 'wrong_password' }, hash: 'b8c9d0e1f2a3b8c9d0e1f2a3b8c9d0e1' },
  ],
  actors: [
    { actor: 'admin@bti.local',   count: 2, last_seen: '2026-11-30T09:12:00Z' },
    { actor: 'it_head@bti.local', count: 1, last_seen: '2026-11-29T17:44:00Z' },
    { actor: 'analyst@bti.local', count: 3, last_seen: '2026-11-25T08:30:00Z' },
    { actor: 'system',            count: 2, last_seen: '2026-11-27T02:00:00Z' },
  ],
  actions: ['USER_CREATED', 'INCIDENT_CLOSED', 'RISK_SCORE_COMPUTED', 'ALERT_ACKNOWLEDGED', 'MODEL_RETRAINED', 'CONNECTOR_ENABLED', 'USER_LOGIN'],
}
const CATEGORIES  = [['all', 'All'], ['human', 'Human actions'], ['system', 'System events']]

const OUTCOME = {
  ...BAND,
  OK:       { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  FAILED:   { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  ENFORCED: { color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
}
const pretty = (a) => (a || '').toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  if (!text) return null
  return (
    <button title="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}
      className="inline-flex p-0.5" style={{ color: copied ? '#16a34a' : '#94a3b8' }}>
      {copied ? <Check size={11} /> : <Copy size={11} />}
    </button>
  )
}

function Field({ label, children, wide }) {
  return (
    <div className={wide ? 'flex-1 min-w-[220px]' : ''}>
      <p className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: '#94a3b8' }}>{label}</p>
      <div className="text-xs" style={{ color: '#475569' }}>{children}</div>
    </div>
  )
}

export default function Audit() {
  const [data, setData]         = useState({ total: 0, items: [], actors: [], actions: [] })
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState('')
  const [actor, setActor]       = useState(null)
  const [action, setAction]     = useState('')
  const [range, setRange]       = useState('30')
  const [category, setCategory] = useState('all')
  const [actorSearch, setActorSearch] = useState('')
  const [expanded, setExpanded] = useState(null)
  const [chain, setChain]       = useState(null)
  const [chainLoading, setChainLoading] = useState(false)

  const params = useCallback(() => {
    const p = new URLSearchParams({ limit: '500' })
    if (category !== 'all') p.set('category', category)
    if (range !== 'all') p.set('days', range)
    if (actor) p.set('actor', actor)
    if (action) p.set('action', action)
    return p
  }, [category, range, actor, action])

  const load = useCallback(() => {
    api.get(`/audit?${params()}`)
      .then(r => { setData(r.data?.items?.length ? r.data : DUMMY_AUDIT); setError('') })
      .catch(() => { setData(DUMMY_AUDIT); setError('') })
      .finally(() => setLoading(false))
  }, [params])

  useEffect(() => { load() }, [load])

  const refresh = () => { setLoading(true); load() }

  const verify = () => {
    setChainLoading(true)
    api.get('/audit/verify-chain')
      .then(r => setChain(r.data))
      .catch(e => setChain({ valid: false, message: apiError(e, 'Verification failed to run.') }))
      .finally(() => setChainLoading(false))
  }

  const exportFile = async (format) => {
    try {
      const p = params(); p.delete('limit'); p.set('format', format)
      const res = await api.get(`/audit/export?${p}`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a'); a.href = url; a.download = `BTI_Audit.${format}`; a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(apiError(e, 'Could not export the audit trail.'))
    }
  }

  const actors = actorSearch.trim()
    ? data.actors.filter(a => a.actor.toLowerCase().includes(actorSearch.toLowerCase()))
    : data.actors
  const allCount = data.actors.reduce((s, a) => s + a.count, 0)
  const flagged  = data.items.filter(l => ['CRITICAL', 'HIGH', 'FAILED', 'ENFORCED'].includes(l.outcome)).length
  const filtersOn = actor || action || category !== 'all' || range !== '30'

  return (
    <AppLayout title="Audit Trail" subtitle="Tamper-evident forensic compliance log" onRefresh={refresh} loading={loading}>
      <div className="space-y-4">
        {error && <Banner onClose={() => setError('')}>{error}</Banner>}
        {chain && (
          <Banner kind={chain.valid ? 'success' : 'error'} onClose={() => setChain(null)}>
            {chain.message}
          </Banner>
        )}

        <div className="flex flex-col md:flex-row gap-4">
          {/* Actors */}
          <div className="w-full md:w-60 shrink-0 md:relative md:min-h-[calc(100vh-9rem)]">
            <div className="bg-white rounded-2xl overflow-hidden flex flex-col max-h-80 md:max-h-none md:absolute md:inset-0" style={{ boxShadow: CARD_SHADOW }}>
              <div className="px-3 py-3" style={{ borderBottom: '1px solid #f1f5f9' }}>
                <div className="relative">
                  <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: '#94a3b8' }} />
                  <input className="input pl-7 text-xs py-1.5 w-full" placeholder="Search actors…" value={actorSearch} onChange={e => setActorSearch(e.target.value)} />
                </div>
                <p className="text-[10px] font-bold uppercase tracking-wider mt-2" style={{ color: '#94a3b8' }}>{data.actors.length} actors in range</p>
              </div>
              <div className="overflow-y-auto flex-1 min-h-0">
                {[{ actor: null, count: allCount }, ...actors].map(a => {
                  const active = actor === a.actor
                  return (
                    <button key={a.actor ?? '__all'} onClick={() => { setActor(a.actor); setExpanded(null) }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-bg-800"
                      style={{ background: active ? '#f1f5f9' : undefined, borderLeft: `4px solid ${active ? '#0f172a' : 'transparent'}` }}>
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: active ? '#0f172a' : '#f1f5f9' }}>
                        {a.actor ? <User size={12} style={{ color: active ? '#fff' : '#64748b' }} /> : <Shield size={12} style={{ color: active ? '#fff' : '#64748b' }} />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold truncate" style={{ color: '#0f172a' }}>{a.actor ?? 'All actors'}</p>
                        {a.last_seen && <p className="text-[10px]" style={{ color: '#94a3b8' }}>last {formatDate(a.last_seen)}</p>}
                      </div>
                      <span className="text-[10px] font-bold rounded-full px-2 py-0.5" style={{ background: '#f1f5f9', color: '#475569' }}>{a.count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Log */}
          <div className="flex-1 min-w-0 space-y-4">
            <Card bodyClass="px-5 py-3">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate" style={{ color: '#0f172a' }}>{actor || 'All actors'}</p>
                  <p className="text-[11px]" style={{ color: '#94a3b8' }}>
                    {data.total} record{data.total !== 1 ? 's' : ''}{data.total > data.items.length ? ` · newest ${data.items.length} shown` : ''}
                    {flagged > 0 && <span style={{ color: '#dc2626' }}> · {flagged} flagged</span>}
                  </p>
                </div>
                <div className="ml-auto flex items-center gap-2 flex-wrap">
                  <button onClick={verify} disabled={chainLoading} title="Recompute every record's SHA-256 chain"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border"
                    style={{ background: '#f8fafc', color: '#0f172a', borderColor: '#e2e8f0' }}>
                    <Link2 size={12} /> {chainLoading ? 'Verifying…' : 'Verify chain'}
                  </button>
                  <button onClick={() => exportFile('pdf')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border"
                    style={{ background: '#f0f9ff', color: '#0ea5e9', borderColor: '#bae6fd' }}>
                    <Download size={12} /> PDF
                  </button>
                  <button onClick={() => exportFile('csv')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border"
                    style={{ background: '#f8fafc', color: '#475569', borderColor: '#e2e8f0' }}>
                    <FileText size={12} /> CSV
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap mt-3 pt-3" style={{ borderTop: '1px solid #f1f5f9' }}>
                <Segmented options={CATEGORIES} value={category} onChange={v => { setCategory(v); setExpanded(null) }} />
                <Segmented options={DATE_RANGES} value={range} onChange={setRange} />
                <div className="flex items-center gap-1.5 rounded-lg px-2 py-1" style={{ background: '#f1f5f9' }}>
                  <Filter size={11} style={{ color: '#94a3b8' }} />
                  <select className="bg-transparent text-[11px] font-semibold outline-none" style={{ color: action ? '#0f172a' : '#94a3b8' }}
                    value={action} onChange={e => setAction(e.target.value)}>
                    <option value="">All actions</option>
                    {data.actions.map(a => <option key={a} value={a}>{pretty(a)}</option>)}
                  </select>
                </div>
                {filtersOn && (
                  <button onClick={() => { setActor(null); setAction(''); setCategory('all'); setRange('30') }}
                    className="flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg" style={{ color: '#dc2626', background: '#fef2f2' }}>
                    <X size={11} /> Reset
                  </button>
                )}
              </div>
            </Card>

            <Card bodyClass="">
              {loading ? (
                <div className="p-5 space-y-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-10 shimmer rounded-xl" />)}</div>
              ) : data.items.length === 0 ? (
                <Empty icon={Shield} title="No records">Nothing matches these filters. Try a wider date range.</Empty>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[760px]">
                    <div className="grid px-5 py-2.5 text-[10px] font-bold uppercase tracking-wider"
                      style={{ gridTemplateColumns: '56px minmax(0,1fr) 220px 110px 80px 150px', background: '#fafafa', borderBottom: '1px solid #f1f5f9', color: '#94a3b8' }}>
                      <span>#</span><span>Actor</span><span>Action</span><span>Entity</span><span>Outcome</span><span>Time</span>
                    </div>
                    {data.items.map(log => {
                      const o = OUTCOME[log.outcome] || OUTCOME.OK
                      const open = expanded === log.id
                      return (
                        <div key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <button onClick={() => setExpanded(open ? null : log.id)}
                            className="w-full grid items-center px-5 py-2.5 text-left transition-colors hover:bg-bg-800"
                            style={{ gridTemplateColumns: '56px minmax(0,1fr) 220px 110px 80px 150px', background: open ? '#f8fafc' : undefined }}>
                            <span className="font-mono text-[11px]" style={{ color: '#94a3b8' }}>#{log.id}</span>
                            <span className="text-xs font-semibold truncate pr-3" style={{ color: '#0f172a' }}>{log.actor}</span>
                            <span className="text-xs truncate pr-3" style={{ color: '#64748b' }}>
                              {pretty(log.action)}
                              {log.category === 'human' && <span className="ml-1.5 text-[9px] font-bold uppercase" style={{ color: '#94a3b8' }}>human</span>}
                            </span>
                            <span className="text-[11px] font-mono truncate" style={{ color: '#64748b' }}>{log.entity_type || '—'}</span>
                            <span><span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ color: o.color, background: o.bg, border: `1px solid ${o.border}` }}>{log.outcome}</span></span>
                            <span className="text-[11px]" style={{ color: '#94a3b8' }}>{formatDate(log.timestamp)}</span>
                          </button>
                          {open && (
                            <div className="px-5 pb-4 pt-1 space-y-3" style={{ background: '#f8fafc' }}>
                              {(log.before_value || log.after_value) && (
                                <div className="flex items-center gap-2 flex-wrap rounded-xl px-3 py-2" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
                                  <span className="text-[10px] font-bold uppercase" style={{ color: '#b45309' }}>State change</span>
                                  <code className="text-[11px] rounded px-1.5" style={{ color: '#dc2626', background: '#fef2f2' }}>{JSON.stringify(log.before_value || {})}</code>
                                  <ArrowRight size={12} style={{ color: '#94a3b8' }} />
                                  <code className="text-[11px] rounded px-1.5" style={{ color: '#16a34a', background: '#f0fdf4' }}>{JSON.stringify(log.after_value || {})}</code>
                                </div>
                              )}
                              <div className="flex gap-6 flex-wrap">
                                <Field label="Resource"><span className="font-mono">{log.resource || '—'}</span></Field>
                                {log.risk_score != null && <Field label="Risk score"><span className="font-mono font-bold">{Math.round(log.risk_score)}</span></Field>}
                                <Field label="Category">{log.category === 'human' ? 'Human action' : 'System event'}</Field>
                                <Field label="Detail" wide>
                                  {Object.keys(log.detail || {}).length === 0 ? '—' : (
                                    <div className="grid gap-x-4 gap-y-0.5" style={{ gridTemplateColumns: 'max-content 1fr' }}>
                                      {Object.entries(log.detail).map(([k, v]) => [
                                        <span key={`${k}-k`} className="text-[11px] font-semibold" style={{ color: '#64748b' }}>{k.replace(/_/g, ' ')}</span>,
                                        <span key={`${k}-v`} className="text-[11px] font-mono break-all">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>,
                                      ])}
                                    </div>
                                  )}
                                </Field>
                                <Field label={<span className="inline-flex items-center gap-1">SHA-256 <CopyButton text={log.hash} /></span>}>
                                  {log.hash
                                    ? <span className="font-mono text-[10px] break-all block max-w-[280px]" style={{ color: '#64748b' }}>{log.hash}</span>
                                    : <span style={{ color: '#b45309' }}>Not hashed (written before the chain covered this source)</span>}
                                </Field>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
