import { useState, useEffect } from 'react'
import { Save, RefreshCw, CheckCircle, XCircle, AlertCircle, Upload } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import RoleGate from '../components/ui/RoleGate'
import api from '../api/client'

const CONNECTOR_NAMES = {
  vpn:    'VPN / Active Directory',
  gdrive: 'Google Drive',
  gitlab: 'GitLab',
  jira:   'Jira',
  slack:  'Slack',
}

export default function Settings() {
  const [weights, setWeights] = useState({ alpha: 0.40, beta: 0.35, gamma: 0.15, delta: 0.10 })
  const [connectors, setConnectors] = useState([])
  const [saving, setSaving] = useState(false)
  const [saveState, setSaveState] = useState(null) // null | 'saved' | 'error'
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState(null) // { ok, message }

  useEffect(() => {
    api.get('/risk/weights').then(r => setWeights(r.data)).catch(() => {})
    // P1: use /connectors/config which returns per-connector status objects
    api.get('/connectors/config').then(r => setConnectors(r.data || [])).catch(() => {})
  }, [])

  const saveWeights = () => {
    const total = Object.values(weights).reduce((a,b) => a+b, 0)
    if (Math.abs(total - 1.0) > 0.01) { alert('Weights must sum to 1.0'); return }
    setSaving(true)
    api.put('/risk/weights', weights)
      .then(() => {
        // P2: only show success when API actually succeeds
        setSaveState('saved')
        setTimeout(() => setSaveState(null), 3000)
      })
      .catch(() => {
        setSaveState('error')
        setTimeout(() => setSaveState(null), 4000)
      })
      .finally(() => setSaving(false))
  }

  const uploadCSV = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setUploadResult(null)
    const form = new FormData()
    form.append('file', file)
    // P3: surface upload result to user
    api.post('/ingestion/upload', form)
      .then(r => {
        const d = r.data
        setUploadResult({ ok: true, message: d.message || `Imported ${d.rows_inserted} rows (${d.rows_skipped} skipped).` })
      })
      .catch(err => {
        const detail = err.response?.data?.detail || 'Upload failed.'
        setUploadResult({ ok: false, message: detail })
      })
      .finally(() => setUploading(false))
    e.target.value = ''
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
            {connectors.map(c => {
              // P1: /connectors/config returns { connector_id, status: 'configured'|'disconnected'|... }
              const ok = c.status === 'configured' || c.status === 'online' || c.status === 'active'
              const label = c.status === 'configured' ? 'Configured' : c.status === 'disconnected' ? 'Offline' : (c.status || 'Unknown')
              return (
                <div key={c.connector_id} className="flex items-center justify-between p-2.5 rounded-lg bg-bg-900 border border-border">
                  <span className="text-sm text-text-primary">{CONNECTOR_NAMES[c.connector_id] || c.connector_id}</span>
                  <div className="flex items-center gap-1.5">
                    {ok ? <CheckCircle size={14} className="text-risk-low" /> : <XCircle size={14} className="text-text-muted" />}
                    <span className={`text-xs ${ok ? 'text-risk-low' : 'text-text-muted'}`}>{label}</span>
                  </div>
                </div>
              )
            })}
            {connectors.length === 0 && (
              <p className="text-xs text-text-muted text-center py-2">Loading connectors...</p>
            )}
          </div>

          {/* P4: CSV upload restricted to admin/manager/hod */}
          <RoleGate roles={['admin','manager','hod']} fallback={null}>
            <div className="mt-4 space-y-2">
              <label className="btn-secondary w-full justify-center cursor-pointer">
                <Upload size={13} />{uploading ? 'Uploading...' : 'Upload CSV Logs'}
                <input type="file" accept=".csv,.json" className="hidden" onChange={uploadCSV} disabled={uploading} />
              </label>
              {uploadResult && (
                <div className={`flex items-start gap-2 p-2.5 rounded-lg text-xs border ${uploadResult.ok ? 'bg-risk-low-bg text-risk-low border-risk-low/30' : 'bg-risk-critical-bg text-risk-critical border-risk-critical/30'}`}>
                  {uploadResult.ok ? <CheckCircle size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
                  <span>{uploadResult.message}</span>
                </div>
              )}
            </div>
          </RoleGate>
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
                { key:'alpha', label:'α: Signal A (ML Anomaly)'        },
                { key:'beta',  label:'β: Signal B (Baseline Deviation)' },
                { key:'gamma', label:'γ: Signal C (Context Indicators)' },
                { key:'delta', label:'δ: Signal D (Asset Tier)'         },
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
              {saveState === 'saved' ? <><CheckCircle size={14}/>Saved!</> :
               saveState === 'error' ? <><XCircle size={14}/>Save Failed</> :
               <><Save size={14}/>{saving ? 'Saving...' : 'Save Weights'}</>}
            </button>
          </div>
        </RoleGate>
      </div>
    </AppLayout>
  )
}
