import { useState, useEffect, useRef } from 'react'
import { Save, RefreshCw, CheckCircle, XCircle, AlertCircle, Upload, Brain, RotateCcw, ChevronDown, ChevronUp, TrendingUp } from 'lucide-react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import RoleGate from '../components/ui/RoleGate'
import api from '../api/client'
import { getApiError } from '../utils/format'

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

  // Retrain state
  const [retrainStatus, setRetrainStatus] = useState(null)   // { is_running, latest }
  const [retrainHistory, setRetrainHistory] = useState([])
  const [retraining, setRetraining] = useState(false)
  const [retrainMsg, setRetrainMsg] = useState(null)         // { ok, text }
  const [rollbackMsg, setRollbackMsg] = useState(null)
  const [rollingBack, setRollingBack] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const pollRef = useRef(null)

  const fetchRetrainStatus = () => {
    api.get('/admin/retrain/status').then(r => setRetrainStatus(r.data)).catch(() => {})
  }
  const fetchRetrainHistory = () => {
    api.get('/admin/retrain/history?limit=10').then(r => setRetrainHistory(r.data || [])).catch(() => {})
  }

  useEffect(() => {
    api.get('/risk/weights').then(r => setWeights(r.data)).catch(() => {})
    // P1: use /connectors/config which returns per-connector status objects
    api.get('/connectors/config').then(r => setConnectors(r.data || [])).catch(() => {})
    fetchRetrainStatus()
    fetchRetrainHistory()
  }, [])

  // Poll every 5s while a run is in progress
  useEffect(() => {
    if (retrainStatus?.is_running) {
      pollRef.current = setInterval(() => {
        fetchRetrainStatus()
        fetchRetrainHistory()
      }, 5000)
    } else {
      clearInterval(pollRef.current)
    }
    return () => clearInterval(pollRef.current)
  }, [retrainStatus?.is_running])

  const triggerRetrain = () => {
    setRetraining(true)
    setRetrainMsg(null)
    api.post('/admin/retrain')
      .then(() => {
        setRetrainMsg({ ok: true, text: 'Retraining started. This may take several minutes.' })
        fetchRetrainStatus()
      })
      .catch(err => {
        setRetrainMsg({ ok: false, text: getApiError(err, 'Failed to start retraining.') })
      })
      .finally(() => setRetraining(false))
  }

  const triggerRollback = () => {
    setRollingBack(true)
    setRollbackMsg(null)
    api.post('/admin/retrain/rollback')
      .then(r => {
        setRollbackMsg({ ok: true, text: r.data.message || 'Rollback successful.' })
      })
      .catch(err => {
        setRollbackMsg({ ok: false, text: getApiError(err, 'Rollback failed.') })
      })
      .finally(() => setRollingBack(false))
  }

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
        setUploadResult({ ok: false, message: getApiError(err, 'Upload failed.') })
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

          {/* P4: CSV upload restricted to admin/manager/it_head */}
          <RoleGate roles={['admin','manager','it_head']} fallback={null}>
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
        <RoleGate roles={['admin','manager','it_head']} fallback={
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
        {/* AUROC Trend Chart (admin only) */}
        <RoleGate roles={['admin']} fallback={null}>
          <div className="card p-5 sm:col-span-2 lg:col-span-3">
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp size={15} className="text-accent-blue" />
              <h3 className="text-sm font-semibold text-text-primary">Model Performance History</h3>
              <span className="ml-auto text-xs text-text-muted">{retrainHistory.length} retrain runs</span>
            </div>
            {retrainHistory.filter(r => r.xgb_auroc_after || r.lstm_auroc_after).length === 0 ? (
              <div className="flex items-center justify-center h-32 text-text-muted text-sm">
                No completed retrain runs yet. AUROC chart will appear after first successful retraining.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart
                  data={[...retrainHistory].reverse().filter(r => r.xgb_auroc_after || r.lstm_auroc_after).map((r, i) => ({
                    run:  `#${r.id}`,
                    date: r.created_at ? new Date(r.created_at).toLocaleDateString() : `Run ${i+1}`,
                    XGBoost: r.xgb_auroc_after  ? parseFloat(r.xgb_auroc_after.toFixed(4))  : null,
                    LSTM:    r.lstm_auroc_after ? parseFloat(r.lstm_auroc_after.toFixed(4)) : null,
                  }))}
                  margin={{ top: 5, right: 20, left: 0, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #2a2a2a)" />
                  <XAxis dataKey="run" tick={{ fontSize: 11, fill: '#6b7280' }} />
                  <YAxis domain={[0.5, 1.0]} tick={{ fontSize: 11, fill: '#6b7280' }} tickFormatter={v => v.toFixed(2)} />
                  <Tooltip
                    contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 8, fontSize: 12 }}
                    formatter={(val, name) => [val?.toFixed(4), name]}
                    labelFormatter={(label, payload) => payload?.[0]?.payload?.date || label}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <ReferenceLine y={0.80} stroke="#4ade80" strokeDasharray="4 4" label={{ value: '0.80 target', fill: '#4ade80', fontSize: 10 }} />
                  <Line type="monotone" dataKey="XGBoost" stroke="#3b82f6" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />
                  <Line type="monotone" dataKey="LSTM"    stroke="#a855f7" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </RoleGate>

        {/* ML Retraining Panel (admin only) */}
        <RoleGate roles={['admin']} fallback={null}>
          <div className="card p-5 sm:col-span-2 lg:col-span-3">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                  <Brain size={15} className="text-accent-blue" />
                  ML Model Retraining
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  Scheduled: every Sunday 02:00 UTC · Semi-supervised on CERT + real events
                </p>
              </div>
              <div className="flex items-center gap-2">
                {retrainStatus?.is_running && (
                  <span className="flex items-center gap-1.5 text-xs text-accent-blue">
                    <RefreshCw size={12} className="animate-spin" /> Running…
                  </span>
                )}
                <button
                  onClick={triggerRetrain}
                  disabled={retraining || retrainStatus?.is_running}
                  className="btn-primary gap-1.5 text-xs px-3 py-1.5"
                >
                  <Brain size={13} />
                  {retraining ? 'Starting…' : retrainStatus?.is_running ? 'In Progress…' : 'Retrain Now'}
                </button>
                <button
                  onClick={triggerRollback}
                  disabled={rollingBack}
                  className="btn-secondary gap-1.5 text-xs px-3 py-1.5"
                >
                  <RotateCcw size={13} />
                  {rollingBack ? 'Rolling back…' : 'Rollback'}
                </button>
              </div>
            </div>

            {/* Status messages */}
            {retrainMsg && (
              <div className={`flex items-start gap-2 p-2.5 rounded-lg text-xs border mb-3 ${retrainMsg.ok ? 'bg-risk-low-bg text-risk-low border-risk-low/30' : 'bg-risk-critical-bg text-risk-critical border-risk-critical/30'}`}>
                {retrainMsg.ok ? <CheckCircle size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
                <span>{retrainMsg.text}</span>
              </div>
            )}
            {rollbackMsg && (
              <div className={`flex items-start gap-2 p-2.5 rounded-lg text-xs border mb-3 ${rollbackMsg.ok ? 'bg-risk-low-bg text-risk-low border-risk-low/30' : 'bg-risk-critical-bg text-risk-critical border-risk-critical/30'}`}>
                {rollbackMsg.ok ? <CheckCircle size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
                <span>{rollbackMsg.text}</span>
              </div>
            )}

            {/* Latest run AUROC display */}
            {retrainStatus?.latest && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                {[
                  { label: 'XGBoost Before', val: retrainStatus.latest.xgb_auroc_before },
                  { label: 'XGBoost After',  val: retrainStatus.latest.xgb_auroc_after  },
                  { label: 'LSTM Before',    val: retrainStatus.latest.lstm_auroc_before },
                  { label: 'LSTM After',     val: retrainStatus.latest.lstm_auroc_after  },
                ].map(({ label, val }) => (
                  <div key={label} className="bg-bg-900 rounded-lg p-3 border border-border text-center">
                    <p className="text-xs text-text-muted mb-1">{label}</p>
                    <p className="text-lg font-mono font-semibold text-text-primary">{val ? val.toFixed(4) : 'N/A'}</p>
                  </div>
                ))}
                <div className="bg-bg-900 rounded-lg p-3 border border-border text-center">
                  <p className="text-xs text-text-muted mb-1">Status</p>
                  <span className={`text-sm font-semibold ${retrainStatus.latest.promoted ? 'text-risk-low' : retrainStatus.latest.status === 'rejected' ? 'text-risk-critical' : 'text-text-muted'}`}>
                    {retrainStatus.latest.promoted ? '✓ Promoted' : retrainStatus.latest.status === 'rejected' ? '✗ Rejected' : retrainStatus.latest.status}
                  </span>
                </div>
                <div className="bg-bg-900 rounded-lg p-3 border border-border text-center">
                  <p className="text-xs text-text-muted mb-1">Training Rows</p>
                  <p className="text-sm font-mono text-text-primary">{(retrainStatus.latest.total_rows || 0).toLocaleString()}</p>
                </div>
                <div className="bg-bg-900 rounded-lg p-3 border border-border text-center">
                  <p className="text-xs text-text-muted mb-1">Duration</p>
                  <p className="text-sm font-mono text-text-primary">{retrainStatus.latest.duration_seconds ? `${retrainStatus.latest.duration_seconds}s` : 'N/A'}</p>
                </div>
                <div className="bg-bg-900 rounded-lg p-3 border border-border text-center">
                  <p className="text-xs text-text-muted mb-1">Triggered By</p>
                  <p className="text-xs font-mono text-text-primary truncate">{retrainStatus.latest.triggered_by || 'N/A'}</p>
                </div>
              </div>
            )}

            {/* History toggle */}
            <button
              onClick={() => setShowHistory(h => !h)}
              className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary transition-colors"
            >
              {showHistory ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              {showHistory ? 'Hide' : 'Show'} retrain history ({retrainHistory.length} runs)
            </button>

            {showHistory && retrainHistory.length > 0 && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-text-muted border-b border-border">
                      <th className="text-left pb-2 pr-4">#</th>
                      <th className="text-left pb-2 pr-4">Triggered By</th>
                      <th className="text-left pb-2 pr-4">Status</th>
                      <th className="text-right pb-2 pr-4">XGB AUROC</th>
                      <th className="text-right pb-2 pr-4">LSTM AUROC</th>
                      <th className="text-right pb-2 pr-4">Rows</th>
                      <th className="text-right pb-2">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {retrainHistory.map(r => (
                      <tr key={r.id} className="border-b border-border/50 hover:bg-bg-900/50">
                        <td className="py-2 pr-4 font-mono text-text-muted">{r.id}</td>
                        <td className="py-2 pr-4 max-w-[120px] truncate text-text-secondary">{r.triggered_by}</td>
                        <td className="py-2 pr-4">
                          <span className={`font-semibold ${r.promoted ? 'text-risk-low' : r.status === 'rejected' ? 'text-risk-critical' : 'text-text-muted'}`}>
                            {r.promoted ? '✓ Promoted' : r.status === 'rejected' ? '✗ Rejected' : r.status}
                          </span>
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-text-primary">
                          {r.xgb_auroc_before ? r.xgb_auroc_before.toFixed(3) : 'N/A'}
                          {r.xgb_auroc_after ? ` > ${r.xgb_auroc_after.toFixed(3)}` : ''}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-text-primary">
                          {r.lstm_auroc_before ? r.lstm_auroc_before.toFixed(3) : 'N/A'}
                          {r.lstm_auroc_after ? ` > ${r.lstm_auroc_after.toFixed(3)}` : ''}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-text-muted">{(r.total_rows || 0).toLocaleString()}</td>
                        <td className="py-2 text-right text-text-muted">{r.created_at ? new Date(r.created_at).toLocaleDateString() : 'N/A'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {showHistory && retrainHistory.length === 0 && (
              <p className="text-xs text-text-muted mt-3 text-center py-2">No retrain history yet.</p>
            )}
          </div>
        </RoleGate>

      </div>
    </AppLayout>
  )
}
