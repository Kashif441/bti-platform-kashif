import { useState, useEffect } from 'react'
import { Download, CheckCircle, AlertCircle, ShieldCheck, Trash2, Monitor } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { CARD_SHADOW } from '../utils/ui'
import api from '../api/client'
import { hasRole } from '../utils/auth'

export default function AgentDownload() {
  const canDelete = hasRole(['admin', 'it_head'])
  const [tokens, setTokens]           = useState([])
  const [downloading, setDownloading] = useState(false)
  const [attempt, setAttempt]         = useState(0)
  const [result, setResult]           = useState(null)
  const [revoking, setRevoking]       = useState(null)

  const fetchTokens = () => {
    api.get('/agent/tokens').then(r => setTokens(r.data || [])).catch(() => {})
  }

  useEffect(() => { fetchTokens() }, [])

  const MAX_ATTEMPTS = 3

  const downloadAgent = async () => {
    setDownloading(true)
    setResult(null)

    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      setAttempt(i)
      try {
        const r = await api.get('/agent/download', { responseType: 'blob', timeout: 0 })
        const url      = URL.createObjectURL(new Blob([r.data], { type: 'application/zip' }))
        const a        = document.createElement('a')
        const filename = r.headers['content-disposition']?.match(/filename="(.+?)"/)?.[1] || 'bti-agent.zip'
        a.href         = url
        a.download     = filename
        a.style.display = 'none'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        setResult({ ok: true })
        fetchTokens()
        break
      } catch (err) {
        if (err?.response?.status === 401) {
          setResult({ ok: false, msg: 'Your session expired - please log in again.' })
          break
        }
        if (i === MAX_ATTEMPTS) {
          const msg = err?.code === 'ECONNABORTED'
            ? 'Download timed out. Try again on a faster connection.'
            : `Download failed after ${MAX_ATTEMPTS} attempts - the connection keeps dropping partway through. Try a different network, or ask IT for a direct copy of the agent.`
          setResult({ ok: false, msg })
        }
        // otherwise fall through and retry
      }
    }

    setDownloading(false)
    setAttempt(0)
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

        <div className="space-y-4">

        <div className="bg-white rounded-2xl p-6" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-3 mb-5">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: '#0f172a' }}>
              <Monitor size={18} className="text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-text-primary">BTI Endpoint Agent</h2>
              <p className="text-xs text-text-muted">Windows background monitoring agent</p>
            </div>
          </div>

          <div className="space-y-3 mb-5">
            {[
              { n: '1', title: 'Download the agent', desc: 'Click below - you will receive a small zip with two files: bti-agent.exe and your unique agent-config.json.' },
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
            {downloading
              ? attempt > 1 ? `Retrying... (attempt ${attempt}/${MAX_ATTEMPTS})` : 'Preparing your agent...'
              : 'Download Agent'}
          </button>

          {result?.ok && (
            <div className="mt-3 flex items-center gap-2 p-3 rounded-lg bg-risk-low-bg border border-risk-low/30 text-xs text-risk-low">
              <CheckCircle size={13} className="shrink-0" />
              Agent downloaded. Extract the zip and double-click bti-agent.exe - no installs needed.
            </div>
          )}
          {result?.ok === false && (
            <div className="mt-3 flex items-center gap-2 p-3 rounded-lg bg-risk-critical-bg border border-risk-critical/30 text-xs text-risk-critical">
              <AlertCircle size={13} className="shrink-0" />
              {result.msg}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-5" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-2 mb-4" style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem' }}>
            <ShieldCheck size={13} style={{ color: '#94a3b8' }} />
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>Your Agent Tokens</span>
            <span className="ml-auto text-[11px]" style={{ color: '#94a3b8' }}>{activeTokens.length} active</span>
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
                  {canDelete && t.status === 'active' && (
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
