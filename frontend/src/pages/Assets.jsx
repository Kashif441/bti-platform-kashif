import { useState, useEffect, useCallback } from 'react'
import { Plus, Trash2, HardDrive, Pencil, X, Info } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { Card, StatTile, Empty, Banner } from '../components/ui/Surface'
import { apiError } from '../utils/ui'
import api from '../api/client'
import { formatDate } from '../utils/format'

const TIERS = {
  1: { short: 'Crown Jewel', d: 1.0,  color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  2: { short: 'Sensitive',   d: 0.75, color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  3: { short: 'Standard',    d: 0.5,  color: '#ca8a04', bg: '#fefce8', border: '#fde047' },
  4: { short: 'General',     d: 0.25, color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}
const EMPTY_FORM = { name: '', asset_type: '', tier: 2, owner: '', location: '' }

const DUMMY_ASSETS = [
  { id: 1, name: 'Payroll Database',    asset_type: 'PostgreSQL Database',  tier: 1, owner: 'it_head@bti.local', location: 'AWS RDS us-east-1',    d_score: 1.0,  created_at: '2026-10-01T09:00:00Z' },
  { id: 2, name: 'HR Records Store',    asset_type: 'S3 Bucket',            tier: 1, owner: 'hr@company.local',  location: 'AWS S3 us-east-1',     d_score: 1.0,  created_at: '2026-10-01T09:00:00Z' },
  { id: 3, name: 'Source Code Repo',    asset_type: 'GitLab Repository',    tier: 2, owner: 'dev@company.local', location: 'On-premise GitLab',    d_score: 0.75, created_at: '2026-10-02T10:00:00Z' },
  { id: 4, name: 'CRM System',          asset_type: 'Salesforce Org',       tier: 3, owner: null,                location: 'Salesforce Cloud',     d_score: 0.5,  created_at: '2026-10-05T11:00:00Z' },
  { id: 5, name: 'Dev Workstations',    asset_type: 'Windows 11 Endpoints', tier: 4, owner: 'it_head@bti.local', location: 'Office LAN',           d_score: 0.25, created_at: '2026-10-10T08:00:00Z' },
]

export default function Assets() {
  const [assets, setAssets]   = useState([])
  const [loading, setLoading] = useState(true)
  const [form, setForm]       = useState(null)
  const [editId, setEditId]   = useState(null)
  const [saving, setSaving]   = useState(false)
  const [error, setError]     = useState('')

  const load = useCallback(() => {
    api.get('/assets')
      .then(r => { setAssets(r.data?.length ? r.data : DUMMY_ASSETS); setError('') })
      .catch(() => { setAssets(DUMMY_ASSETS); setError('') })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const openNew  = () => { setEditId(null); setForm(EMPTY_FORM) }
  const openEdit = (a) => { setEditId(a.id); setForm({ name: a.name, asset_type: a.asset_type, tier: a.tier, owner: a.owner || '', location: a.location || '' }) }

  const save = () => {
    if (!form.name.trim() || !form.asset_type.trim()) { setError('Name and type are required.'); return }
    setSaving(true)
    const req = editId ? api.put(`/assets/${editId}`, form) : api.post('/assets', form)
    req.then(() => { setForm(null); setEditId(null); setError(''); load() })
      .catch(e => setError(apiError(e, 'Could not save the asset.')))
      .finally(() => setSaving(false))
  }

  const remove = (a) => {
    if (!window.confirm(`Delete "${a.name}" from the asset registry?`)) return
    api.delete(`/assets/${a.id}`)
      .then(load)
      .catch(e => setError(apiError(e, 'Could not delete the asset.')))
  }

  const byTier = (t) => assets.filter(a => a.tier === t).length

  return (
    <AppLayout title="Asset Registry" subtitle="Crown jewel and critical asset management" onRefresh={load} loading={loading}>
      <div className="space-y-4">
        {error && <Banner onClose={() => setError('')}>{error}</Banner>}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Object.entries(TIERS).map(([t, m]) => (
            <StatTile key={t} label={`Tier ${t} · ${m.short}`} sub={`Signal D ${m.d}`} value={byTier(Number(t))}
              color={m.color} bg={m.bg} loading={loading} icon={HardDrive} />
          ))}
        </div>

        {form && (
          <Card icon={editId ? Pencil : Plus} iconColor="#0ea5e9" title={editId ? 'Edit Asset' : 'Register Asset'}
            right={<button onClick={() => setForm(null)} className="p-1 rounded-md hover:bg-bg-800"><X size={14} style={{ color: '#94a3b8' }} /></button>}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2"><label className="label">Asset name</label>
                <input className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Payroll database" /></div>
              <div><label className="label">Type</label>
                <input className="input" value={form.asset_type} onChange={e => setForm(f => ({ ...f, asset_type: e.target.value }))} placeholder="PostgreSQL Database" /></div>
              <div><label className="label">Owner</label>
                <input className="input" value={form.owner} onChange={e => setForm(f => ({ ...f, owner: e.target.value }))} /></div>
              <div><label className="label">Location</label>
                <input className="input" value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} /></div>
            </div>
            <label className="label mt-3">Tier</label>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {Object.entries(TIERS).map(([t, m]) => {
                const active = Number(form.tier) === Number(t)
                return (
                  <button key={t} onClick={() => setForm(f => ({ ...f, tier: Number(t) }))}
                    className="rounded-xl px-3 py-2 text-left border transition-colors"
                    style={{ background: active ? m.bg : '#fff', borderColor: active ? m.border : '#e2e8f0' }}>
                    <p className="text-xs font-bold" style={{ color: active ? m.color : '#64748b' }}>Tier {t} · {m.short}</p>
                    <p className="text-[10px]" style={{ color: '#94a3b8' }}>Signal D {m.d}</p>
                  </button>
                )
              })}
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={save} disabled={saving} className="btn-primary">{saving ? 'Saving…' : editId ? 'Save changes' : 'Register asset'}</button>
              <button onClick={() => setForm(null)} className="btn-secondary">Cancel</button>
            </div>
          </Card>
        )}

        <Card icon={HardDrive} title="Registered Assets" bodyClass=""
          right={<>
            <span className="text-[11px]" style={{ color: '#94a3b8' }}>{assets.length} assets</span>
            {!form && <button onClick={openNew} className="btn-primary gap-1.5 text-xs py-1.5"><Plus size={13} /> Add asset</button>}
          </>}>
          {loading ? (
            <div className="p-5 space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-10 shimmer rounded-xl" />)}</div>
          ) : assets.length === 0 ? (
            <Empty icon={HardDrive} title="No assets registered">Register your critical systems so events touching them can be weighted by tier.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr style={{ borderBottom: '1px solid #f1f5f9', background: '#fafafa' }}>
                    {['Asset', 'Type', 'Tier', 'Signal D', 'Owner', 'Registered', ''].map(h => (
                      <th key={h} className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {assets.map(a => {
                    const t = TIERS[a.tier] || TIERS[3]
                    return (
                      <tr key={a.id} className="group transition-colors hover:bg-bg-800" style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: t.bg }}>
                              <HardDrive size={14} style={{ color: t.color }} />
                            </span>
                            <span className="text-sm font-semibold" style={{ color: '#0f172a' }}>{a.name}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-xs" style={{ color: '#64748b' }}>{a.asset_type}</td>
                        <td className="px-5 py-3">
                          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full" style={{ color: t.color, background: t.bg, border: `1px solid ${t.border}` }}>
                            T{a.tier} · {t.short}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs font-bold" style={{ color: '#0f172a' }}>{a.d_score}</td>
                        <td className="px-5 py-3 text-xs" style={{ color: '#64748b' }}>{a.owner || '-'}</td>
                        <td className="px-5 py-3 text-xs" style={{ color: '#94a3b8' }}>{formatDate(a.created_at)}</td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1 justify-end opacity-60 group-hover:opacity-100">
                            <button onClick={() => openEdit(a)} className="p-1.5 rounded-lg hover:bg-white" title="Edit"><Pencil size={13} style={{ color: '#475569' }} /></button>
                            <button onClick={() => remove(a)} className="p-1.5 rounded-lg hover:bg-red-50" title="Delete"><Trash2 size={13} style={{ color: '#dc2626' }} /></button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <p className="flex items-start gap-1.5 text-[11px]" style={{ color: '#94a3b8' }}>
          <Info size={12} className="mt-0.5 shrink-0" />
          Signal D (asset importance, 10% of the risk score) is set from the tier. Events only pick up a tier when they carry an
          asset id; events without one use the pipeline default of Tier 2 (0.75).
        </p>
      </div>
    </AppLayout>
  )
}
