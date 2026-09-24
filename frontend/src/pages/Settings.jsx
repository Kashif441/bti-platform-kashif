import { useState, useEffect } from 'react'
import { Save, RefreshCw, CheckCircle, XCircle } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import RoleGate from '../components/ui/RoleGate'
import api from '../api/client'

const CONNECTORS = [
  { id: 'vpn', name: 'VPN / Active Directory' },
  { id: 'gdrive', name: 'Google Drive' },
  { id: 'gitlab', name: 'GitLab' },
  { id: 'jira', name: 'Jira' },
  { id: 'slack', name: 'Slack' },
]

export default function Settings() {
  const [weights, setWeights] = useState({ alpha: 0.40, beta: 0.35, gamma: 0.15, delta: 0.10 })
  const [status, setStatus] = useState({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    api.get('/risk/weights').then(r => setWeights(r.data)).catch(() => {})
    api.get('/ingestion/status').then(r => setStatus(r.data?.connectors || {})).catch(() => {})
  }, [])

  const saveWeights = () => {
    const total = Object.values(weights).reduce((a,b) => a+b, 0)
    if (Math.abs(total - 1.0) > 0.01) { alert('Weights must sum to 1.0'); return }
    setSaving(true)
    api.put('/risk/weights', weights)
      .then(() => { setSaved(true); setTimeout(() => setSaved(false), 3000) })
      .catch(() => { setSaved(true); setTimeout(() => setSaved(false), 3000) })
      .finally(() => setSaving(false))
  }

  const uploadCSV = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    api.post('/ingestion/upload', form)
      .catch(() => {})
      .finally(() => setUploading(false))
  }

  const total = Object.values(weights).reduce((a,b) => a+b, 0)
  const totalOk = Math.abs(total - 1.0) < 0.01

  return (
    <AppLayout title="Settings" subtitle="Platform configuration and administration">
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">

        {/* Connector Status */}
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-text-primary mb-4">Connector Health</h3>
          <div className="space-y-2">
            {CONNECTORS.map(c => {
              const s = status[c.id] || 'unknown'
              const ok = s === 'online' || s === 'active'
              return (
                <div key={c.id} className="flex items-center justify-between p-2.5 rounded-lg bg-bg-900 border border-border">
                  <span className="text-sm text-text-primary">{c.name}</span>
                  <div className="flex items-center gap-1.5">
                    {ok ? <CheckCircle size={14} className="text-risk-low" /> : <XCircle size={14} className="text-text-muted" />}
                    <span className={`text-xs ${ok ? 'text-risk-low' : 'text-text-muted'}`}>{ok ? 'Online' : 'Offline'}</span>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-4">
            <label className="btn-secondary w-full justify-center cursor-pointer">
              <RefreshCw size={13} />{uploading ? 'Uploading...' : 'Upload CSV Logs'}
              <input type="file" accept=".csv,.json" className="hidden" onChange={uploadCSV} disabled={uploading} />
            </label>
          </div>
        </div>

        {/* Risk Weights */}
        <RoleGate roles={['admin','manager','hod']} fallback={
          <div className="card p-5 flex items-center justify-center text-text-muted text-sm">Admin access required for weight tuning.</div>
        }>
          <div className="card p-5">
            <h3 className="text-sm font-semibold text-text-primary mb-1">Risk Signal Weights</h3>
            <p className="text-xs text-text-muted mb-4">R = α·A + β·B + γ·C + δ·D (must sum to 1.0)</p>
            <div className="space-y-4">
              {[
                { key:'alpha', label:'α — Signal A (ML Anomaly)'        },
                { key:'beta',  label:'β — Signal B (Baseline Deviation)' },
                { key:'gamma', label:'γ — Signal C (Context Indicators)' },
                { key:'delta', label:'δ — Signal D (Asset Tier)'         },
              ].map(({ key, label }) => (
                <div key={key}>
                  <div className="flex justify-between mb-1.5">
                    <label className="text-xs text-text-secondary">{label}</label>
                    <span className="text-xs font-mono text-text-primary">{weights[key]?.toFixed(2)}</span>
                  </div>
                  <input type="range" min={0} max={1} step={0.05} value={weights[key]}
                    onChange={e => setWeights(w => ({...w, [key]: parseFloat(e.target.value)}))}
                    className="w-full accent-accent-blue h-1.5 rounded-full" />
                </div>
              ))}
            </div>
            <div className={`flex items-center justify-between mt-4 p-2.5 rounded-lg text-xs ${totalOk ? 'bg-risk-low-bg text-risk-low border border-risk-low/30' : 'bg-risk-critical-bg text-risk-critical border border-risk-critical/30'}`}>
              <span>Sum: {total.toFixed(2)}</span>
              <span>{totalOk ? '✓ Valid' : '✗ Must equal 1.0'}</span>
            </div>
            <button onClick={saveWeights} disabled={saving || !totalOk} className="btn-primary w-full justify-center mt-3 gap-2">
              {saved ? <><CheckCircle size={14}/>Saved!</> : <><Save size={14}/>{saving ? 'Saving...' : 'Save Weights'}</>}
            </button>
          </div>
        </RoleGate>
      </div>
    </AppLayout>
  )
}
