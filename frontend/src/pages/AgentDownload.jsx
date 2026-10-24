import { useState, useEffect } from 'react'
import { Download, CheckCircle, AlertCircle, ShieldCheck, Trash2, Monitor } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'

export default function AgentDownload() {
  const [tokens, setTokens]           = useState([])
  const [downloading, setDownloading] = useState(false)
  const [result, setResult]           = useState(null)
  const [revoking, setRevoking]       = useState(null)

  const fetchTokens = () => {
    api.get('/agent/tokens').then(r => setTokens(r.data || [])).catch(() => {})
  }

  useEffect(() => { fetchTokens() }, [])

  const downloadAgent = () => {
    setDownloading(true)
    setResult(null)
    // timeout: 0 = no limit — the zip is ~73 MB and would exceed the default 15 s on slow connections
    api.get('/agent/download', { responseType: 'blob', timeout: 0 })
      .then(r => {
        const url      = URL.createObjectURL(new Blob([r.data], { type: 'application/zip' }))
        const a        = document.createElement('a')
        const filename = r.headers['content-disposition']?.match(/filename="(.+?)"/)?.[1] || 'bti-agent.zip'
        a.href         = url
        a.download     = filename
        // Must be in the DOM for Firefox and some Chromium builds to trigger the save dialog
        a.style.display = 'none'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        setResult({ ok: true })
        fetchTokens()
      })
      .catch(err => {
        const msg = err?.code === 'ECONNABORTED'
          ? 'Download timed out. Try again on a faster connection.'
          : 'Download failed. Please try again.'
        setResult({ ok: false, msg })
      })
      .finally(() => setDownloading(false))
  }

  const revokeToken = (id) => {
    setRevoking(id)
    api.delete(`/agent/tokens/${id}`)
      .then(() => fetchTokens())
      .catch(() => {})
      .finally(() => setRevoking(null))
  }

  const activeTokens = tokens.filter(t => t.status === 'active')

  return (
    <AppLayout title="Endpoint Agent" subtitle="Download and manage your monitoring agent">
      <div className="max-w-2xl mx-auto space-y-5">

        {/* Page header */}
        <div>
          <h1 className="text-xl font-bold text-text-primary">Endpoint Agent</h1>
          <p className="text-sm text-text-secondary mt-0.5">Download, deploy and manage the BTI Windows monitoring agent</p>
        </div>

        <div className="space-y-4">

        {/* Download card */}
        <div className="card p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: 'linear-gradient(135deg, #0f172a, #0f172a)' }}>
              <Monitor size={18} className="text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-text-primary">BTI Endpoint Agent</h2>
              <p className="text-xs text-text-muted">Windows background monitoring agent</p>
            </div>
          </div>

          {/* Steps */}
          <div className="space-y-3 mb-5">
            {[
              { n: '1', title: 'Download the agent', desc: 'Click below — you will receive a small zip with two files: bti-agent.exe and your unique agent-config.json.' },
              { n: '2', title: 'Extract both files', desc: 'Right-click the zip → Extract All. Place bti-agent.exe and agent-config.json in the same folder.' },
              { n: '3', title: 'Double-click bti-agent.exe', desc: 'No installation needed. The consent screen will confirm your account is ready.' },
              { n: '4', title: 'Click Enable Protection', desc: 'The agent minimises to the system tray and silently monitors in the background.' },
            ].map(s => (
              <div key={s.n} className="flex gap-3">
                <div className="w-6 h-6 rounded-full bg-accent-blue/15 border border-accent-blue/30 flex items-center justify-center shrink-0 mt-0.5">
                  <span className="text-[10px] font-bold text-accent-blue">{s.n}</span>
                </div>
                <div>
                  <p className="text-xs font-semibold text-text-primary">{s.title}</p>
                  <p className="text-xs text-text-muted">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={downloadAgent}
            disabled={downloading}
            className="btn-primary w-full justify-center gap-2 py-3"
          >
            <Download size={15} />
            {downloading ? 'Preparing your agent...' : 'Download Agent'}
          </button>

          {result?.ok && (
            <div className="mt-3 flex items-center gap-2 p-3 rounded-lg bg-risk-low-bg border border-risk-low/30 text-xs text-risk-low">
              <CheckCircle size={13} className="shrink-0" />
              Agent downloaded. Extract the zip and double-click bti-agent.exe — no installs needed.
            </div>
          )}
          {result?.ok === false && (
            <div className="mt-3 flex items-center gap-2 p-3 rounded-lg bg-risk-critical-bg border border-risk-critical/30 text-xs text-risk-critical">
              <AlertCircle size={13} className="shrink-0" />
              {result.msg}
            </div>
          )}
        </div>

        {/* Token list */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck size={14} className="text-accent-blue" />
            <h3 className="text-sm font-semibold text-text-primary">Your Agent Tokens</h3>
            <span className="ml-auto text-xs text-text-muted">{activeTokens.length} active</span>
          </div>

          {tokens.length === 0 ? (
            <p className="text-xs text-text-muted text-center py-6">
              No tokens yet. Download the agent above to generate one.
            </p>
          ) : (
            <div className="space-y-2">
              {tokens.map(t => (
                <div key={t.id} className="flex items-center justify-between p-3 rounded-lg bg-bg-900 border border-border gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        t.status === 'active'  ? 'bg-risk-low-bg text-risk-low' :
                        t.status === 'revoked' ? 'bg-bg-700 text-text-muted' :
                        'bg-risk-high-bg text-risk-high'
                      }`}>
                        {t.status.toUpperCase()}
                      </span>
                      <span className="text-xs text-text-secondary truncate">{t.label || t.user_id}</span>
                    </div>
                    <p className="text-[10px] text-text-muted">
                      Issued {t.issued_at?.slice(0, 10)} · Expires {t.expires_at?.slice(0, 10)}
                    </p>
                  </div>
                  {t.status === 'active' && (
                    <button
                      onClick={() => revokeToken(t.id)}
                      disabled={revoking === t.id}
                      className="shrink-0 p-1.5 rounded hover:bg-risk-critical-bg text-text-muted hover:text-risk-critical transition-colors"
                      title="Revoke this token"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        </div>
      </div>
    </AppLayout>
  )
}
