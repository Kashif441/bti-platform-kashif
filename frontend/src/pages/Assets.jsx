import { useState, useEffect } from 'react'
import { Plus, Trash2, HardDrive } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import { Table, Th, Td, Tr } from '../components/ui/Table'
import EmptyState from '../components/ui/EmptyState'
import api from '../api/client'
import { formatDate } from '../utils/format'

const TIERS = {
  1: { label: 'TIER 1 — Crown Jewel', color: '#ef4444', d: 1.0 },
  2: { label: 'TIER 2 — Sensitive',   color: '#f97316', d: 0.75 },
  3: { label: 'TIER 3 — Standard',    color: '#eab308', d: 0.50 },
  4: { label: 'TIER 4 — General',     color: '#22c55e', d: 0.25 },
}

export default function Assets() {
  const [assets, setAssets] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ name: '', asset_type: '', tier: 2, owner: '', location: '' })

  const fetchAssets = () => {
    api.get('/assets')
      .then(r => setAssets(r.data || []))
      .catch(() => setAssets([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchAssets() }, [])

  const save = () => {
    api.post('/assets', { ...form, tier: Number(form.tier), d_score: TIERS[form.tier]?.d || 0.5 })
      .then(() => {
        setShowForm(false)
        setForm({ name:'', asset_type:'', tier:2, owner:'', location:'' })
        fetchAssets()
      })
      .catch(() => fetchAssets())
  }

  const del = (id) => {
    api.delete(`/assets/${id}`)
      .then(() => fetchAssets())
      .catch(() => fetchAssets())
  }

  return (
    <AppLayout title="Asset Registry" subtitle="Crown jewel and critical asset management">
      <PageHeader title="Asset Registry"
        actions={<button onClick={() => setShowForm(v => !v)} className="btn-primary gap-2"><Plus size={14}/>Add Asset</button>}
      />
      {showForm && (
        <div className="card p-5 mb-4 animate-slide-in">
          <h3 className="text-sm font-semibold text-text-primary mb-4">Register New Asset</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className="label">Asset Name</label><input className="input" value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="Core Database Server" /></div>
            <div><label className="label">Type</label><input className="input" value={form.asset_type} onChange={e=>setForm(f=>({...f,asset_type:e.target.value}))} placeholder="database" /></div>
            <div><label className="label">Tier</label>
              <select className="input" value={form.tier} onChange={e=>setForm(f=>({...f,tier:Number(e.target.value)}))}>
                {Object.entries(TIERS).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div><label className="label">Owner</label><input className="input" value={form.owner} onChange={e=>setForm(f=>({...f,owner:e.target.value}))} /></div>
            <div><label className="label">Location</label><input className="input" value={form.location} onChange={e=>setForm(f=>({...f,location:e.target.value}))} /></div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={save} className="btn-primary">Save Asset</button>
            <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}
      <div className="card">
        {loading ? <div className="p-6 space-y-2">{Array.from({length:4}).map((_,i)=><div key={i} className="h-10 shimmer rounded"/>)}</div>
        : assets.length === 0 ? <EmptyState icon="🖥️" title="No assets" message="Register your first critical asset." />
        : (
          <Table minWidth="600px">
            <thead><tr className="border-b border-border">
              <Th>Name</Th><Th>Type</Th><Th>Tier</Th><Th>Signal D</Th><Th>Owner</Th><Th>Registered</Th><Th></Th>
            </tr></thead>
            <tbody>
              {assets.map(a => (
                <Tr key={a.id}>
                  <Td><span className="font-medium flex items-center gap-2"><HardDrive size={13} className="text-text-muted" />{a.name}</span></Td>
                  <Td><span className="font-mono text-xs text-text-muted">{a.asset_type}</span></Td>
                  <Td><span className="text-xs font-semibold" style={{color: TIERS[a.tier]?.color}}>{TIERS[a.tier]?.label?.split(' — ')[0] || `T${a.tier}`}</span></Td>
                  <Td><span className="font-mono text-text-secondary text-xs">{a.d_score}</span></Td>
                  <Td><span className="text-text-muted text-xs">{a.owner || '—'}</span></Td>
                  <Td><span className="text-text-muted text-xs">{formatDate(a.created_at)}</span></Td>
                  <Td><button onClick={() => del(a.id)} className="btn-ghost p-1 text-risk-critical hover:bg-risk-critical-bg"><Trash2 size={13}/></button></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </AppLayout>
  )
}
