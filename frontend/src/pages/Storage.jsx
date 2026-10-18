import { useState, useEffect } from 'react'
import {
  Download, Upload, Database, HardDrive, Shield,
  Clock, CheckCircle, XCircle, AlertCircle,
  RefreshCw, FileText, Send, X, Smartphone
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'
import { formatDate, formatBytes } from '../utils/format'
import { getUser, hasRole } from '../utils/auth'
import { getApiError } from '../utils/format'

// ── TOTP Vault Gate ──────────────────────────────────────────────────────────
function TotpModal({ onVerified, onSetupNeeded }) {
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const verify = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.post('/auth/verify-totp', { code })
      await api.post('/storage/vault-access')
      onVerified()
    } catch (err) {
      const detail = getApiError(err, '')
      if (err.response?.status === 400 && detail.includes('not enabled')) {
        onSetupNeeded()
      } else {
        setError(detail || 'Invalid code. Try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="card p-8 w-full max-w-sm">
        <div className="text-center mb-6">
          <Smartphone size={32} className="mx-auto mb-3 text-text-secondary" />
          <h2 className="text-lg font-bold text-text-primary">Vault Security Check</h2>
          <p className="text-text-secondary text-sm mt-1">
            Enter the 6-digit code from Google Authenticator to access your vault.
          </p>
        </div>
        {error && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            {error}
          </div>
        )}
        <form onSubmit={verify} className="space-y-4">
          <input
            className="input text-center text-2xl tracking-widest font-mono"
            type="text"
            maxLength={6}
            value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="000000"
            autoFocus
            required
          />
          <button type="submit" disabled={loading || code.length !== 6} className="btn-primary w-full">
            {loading ? 'Verifying...' : 'Open Vault'}
          </button>
        </form>
        <div className="text-center mt-4">
          <a href="/reset-totp" className="text-xs text-text-secondary hover:text-text-primary underline">
            Lost your authenticator? Reset it here
          </a>
        </div>
      </div>
    </div>
  )
}

// ── helpers ──────────────────────────────────────────────────────────────────

const STATUS_META = {
  pending:  { color: '#ca8a04', bg: '#fefce8', border: '#fde047', icon: Clock,       label: 'Pending'  },
  approved: { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', icon: CheckCircle, label: 'Approved' },
  rejected: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca', icon: XCircle,     label: 'Rejected' },
}

function DownloadLinkButton({ requestId }) {
  const [loading, setLoading] = useState(false)
  const [url, setUrl] = useState(null)

  const fetch = () => {
    setLoading(true)
    api.get(`/storage/recovery/${requestId}/download-link`)
      .then(r => setUrl(r.data.download_url))
      .catch(() => alert('Could not generate download link.'))
      .finally(() => setLoading(false))
  }

  if (url) {
    return (
      <a href={url} target="_blank" rel="noreferrer"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 7, padding: '5px 10px', textDecoration: 'none' }}>
        <Download size={11} /> Download
      </a>
    )
  }

  return (
    <button onClick={fetch} disabled={loading}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: '#4f46e5', background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: 7, padding: '5px 10px', cursor: 'pointer' }}>
      <Download size={11} />{loading ? 'Loading…' : 'Get Link'}
    </button>
  )
}

function StatusBadge({ status }) {
  const m = STATUS_META[status] || STATUS_META.pending
  const Icon = m.icon
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: 11, fontWeight: 700, color: m.color,
      background: m.bg, border: `1px solid ${m.border}`,
      borderRadius: 99, padding: '3px 10px',
    }}>
      <Icon size={10} />{m.label}
    </span>
  )
}

// ── Request Recovery Modal ────────────────────────────────────────────────────

function RequestModal({ file, onClose, onSuccess }) {
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)

  const submit = async () => {
    if (!reason.trim()) { setError('Please explain why you need this file.'); return }
    setSending(true)
    setError(null)
    try {
      await api.post('/storage/recovery/request', {
        file_name: file.key.split('/').pop(),
        s3_key:    file.key,
        reason:    reason.trim(),
      })
      onSuccess()
      onClose()
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to submit request.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 16, padding: '28px', width: 440, boxShadow: '0 20px 60px rgba(0,0,0,.15)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileText size={16} style={{ color: '#4f46e5' }} />
            </div>
            <div>
              <p style={{ fontSize: 14, fontWeight: 700, color: '#111' }}>Request File Recovery</p>
              <p style={{ fontSize: 11, color: '#888' }}>Requires manager approval</p>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa' }}><X size={16} /></button>
        </div>

        <div style={{ background: '#f8fafc', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 2 }}>File</p>
          <p style={{ fontSize: 12, color: '#333', fontFamily: 'monospace', wordBreak: 'break-all' }}>{file.key}</p>
        </div>

        <label style={{ fontSize: 11, fontWeight: 700, color: '#555', display: 'block', marginBottom: 6 }}>
          Reason for recovery <span style={{ color: '#dc2626' }}>*</span>
        </label>
        <textarea
          rows={3}
          placeholder="e.g. Files were deleted by attacker, I need these for project deadline..."
          value={reason}
          onChange={e => setReason(e.target.value)}
          style={{ width: '100%', border: '1.5px solid #ebebeb', borderRadius: 10, padding: '10px 12px', fontSize: 13, resize: 'vertical', outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }}
          onFocus={e => e.target.style.borderColor = '#4f46e5'}
          onBlur={e => e.target.style.borderColor = '#ebebeb'}
        />

        {error && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, color: '#dc2626', fontSize: 12 }}>
            <AlertCircle size={12} />{error}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <button onClick={onClose} style={{ flex: 1, border: '1px solid #ebebeb', borderRadius: 10, padding: '10px', fontSize: 13, fontWeight: 600, color: '#666', background: '#fff', cursor: 'pointer' }}>Cancel</button>
          <button onClick={submit} disabled={sending} style={{
            flex: 1, border: 'none', borderRadius: 10, padding: '10px',
            fontSize: 13, fontWeight: 700, color: '#fff',
            background: sending ? '#a5b4fc' : '#4f46e5',
            cursor: sending ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}>
            {sending ? <span style={{ width: 12, height: 12, border: '2px solid #fff', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin .7s linear infinite' }} /> : <Send size={13} />}
            Submit Request
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Review Modal (Manager / Admin) ────────────────────────────────────────────

function ReviewModal({ request, onClose, onDone }) {
  const [note, setNote]       = useState('')
  const [acting, setActing]   = useState(null)
  const [error, setError]     = useState(null)
  const [approved, setApproved] = useState(false)

  const act = async (action) => {
    setActing(action)
    setError(null)
    try {
      await api.post(`/storage/recovery/${request.id}/${action}`, {
        note: note.trim(),
      })
      if (action === 'approve') {
        setApproved(true)
      } else {
        onDone(); onClose()
      }
    } catch (e) {
      setError(e.response?.data?.detail || 'Action failed.')
    } finally {
      setActing(null)
    }
  }

  if (approved) {
    return (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
        <div style={{ background: '#fff', borderRadius: 16, padding: '28px', width: 400, textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.15)' }}>
          <CheckCircle size={40} style={{ color: '#16a34a', margin: '0 auto 14px' }} />
          <p style={{ fontSize: 15, fontWeight: 700, color: '#111', marginBottom: 6 }}>Request Approved</p>
          <p style={{ fontSize: 13, color: '#555', marginBottom: 20 }}>
            A secure download link has been sent directly to the employee's email address.
            The link expires in 1 hour.
          </p>
          <button onClick={() => { onDone(); onClose() }} style={{
            background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 10,
            padding: '10px 28px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
          }}>Close</button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 16, padding: '28px', width: 460, boxShadow: '0 20px 60px rgba(0,0,0,.15)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: '#111' }}>Review Recovery Request #{request.id}</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa' }}><X size={16} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
          {[
            { label: 'Requested By', value: request.user_id },
            { label: 'File',         value: request.file_name },
            { label: 'Reason',       value: request.reason },
            { label: 'Submitted',    value: formatDate(request.created_at) },
          ].map(({ label, value }) => (
            <div key={label} style={{ background: '#f8fafc', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 12px' }}>
              <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 3 }}>{label}</p>
              <p style={{ fontSize: 12, color: '#333' }}>{value}</p>
            </div>
          ))}
        </div>

        <label style={{ fontSize: 11, fontWeight: 700, color: '#555', display: 'block', marginBottom: 6 }}>Note (optional)</label>
        <textarea
          rows={2}
          placeholder="Add a note for the employee..."
          value={note}
          onChange={e => setNote(e.target.value)}
          style={{ width: '100%', border: '1.5px solid #ebebeb', borderRadius: 10, padding: '8px 12px', fontSize: 12, resize: 'none', outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }}
        />

        {error && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, color: '#dc2626', fontSize: 12 }}>
            <AlertCircle size={12} />{error}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <button onClick={() => act('reject')} disabled={!!acting} style={{
            flex: 1, border: '1px solid #fecaca', borderRadius: 10, padding: '10px',
            fontSize: 13, fontWeight: 700, color: '#dc2626', background: '#fef2f2',
            cursor: acting ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}>
            <XCircle size={13} /> Reject
          </button>
          <button onClick={() => act('approve')} disabled={!!acting} style={{
            flex: 2, border: 'none', borderRadius: 10, padding: '10px',
            fontSize: 13, fontWeight: 700, color: '#fff',
            background: acting === 'approve' ? '#a5b4fc' : '#4f46e5',
            cursor: acting ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}>
            <CheckCircle size={13} /> Approve & Generate Link
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function Storage() {
  const user      = getUser()
  const isManager   = hasRole(['admin', 'it_head', 'manager'])
  const isEmployee = user?.role === 'employee'
  const userRole  = user?.role || 'employee'

  // TOTP gate — employees must verify before seeing vault content
  const [vaultUnlocked, setVaultUnlocked] = useState(!isEmployee)
  const [showTotpModal, setShowTotpModal] = useState(isEmployee)
  const [needsTotpSetup, setNeedsTotpSetup] = useState(false)

  const [tab, setTab]             = useState(isManager ? 'vault' : 'my-files')
  const [files, setFiles]         = useState([])
  const [myFiles, setMyFiles]     = useState([])
  const [requests, setRequests]   = useState([])
  const [myRequests, setMine]     = useState([])
  const [loading, setLoading]     = useState(!isEmployee) // don't load until vault unlocked
  const [uploading, setUploading] = useState(false)
  const [modalFile, setModalFile] = useState(null)
  const [reviewReq, setReview]    = useState(null)
  const [statusFilter, setStatusFilter] = useState('pending')

  const onVaultVerified = () => {
    setShowTotpModal(false)
    setVaultUnlocked(true)
    setLoading(true)
    Promise.all([
      isManager ? fetchVault() : Promise.resolve(),
      fetchMyFiles(),
      fetchRequests(),
      fetchMine(),
    ]).finally(() => setLoading(false))
  }

  const fetchVault = () =>
    api.get('/storage/browse')
      .then(r => setFiles(r.data.files || [])).catch(() => setFiles([]))

  const fetchMyFiles = () =>
    api.get('/storage/my-files')
      .then(r => setMyFiles(Array.isArray(r.data) ? r.data : [])).catch(() => setMyFiles([]))

  const fetchRequests = () => {
    if (!isManager) return Promise.resolve()
    return api.get(`/storage/recovery/requests?status=${statusFilter}`)
      .then(r => setRequests(Array.isArray(r.data) ? r.data : [])).catch(() => setRequests([]))
  }

  const fetchMine = () =>
    api.get('/storage/recovery/my-requests')
      .then(r => setMine(Array.isArray(r.data) ? r.data : [])).catch(() => setMine([]))

  useEffect(() => {
    setLoading(true)
    Promise.all([
      isManager ? fetchVault() : Promise.resolve(),
      fetchMyFiles(),
      fetchRequests(),
      fetchMine(),
    ]).finally(() => setLoading(false))
  }, [statusFilter])

  const upload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    form.append('user_id', user?.username || 'manual_upload')
    form.append('reason', 'Manual vault upload')
    api.post('/storage/backup', form)
      .then(() => fetchVault()).catch(() => {}).finally(() => setUploading(false))
  }

  const download = (key) =>
    api.get(`/storage/download/${encodeURIComponent(key)}`)
      .then(r => window.open(r.data.download_url)).catch(() => {})

  const pendingCount = requests.filter(r => r.status === 'pending').length

  return (
    <AppLayout title="Storage Vault" subtitle="Secure cloud backup and file recovery">
      {showTotpModal && (
        <TotpModal
          onVerified={onVaultVerified}
          onSetupNeeded={() => { setShowTotpModal(false); window.location.href = '/setup-totp' }}
        />
      )}

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px,1fr))', gap: 12, marginBottom: 20 }}>
        {[
          { label: 'Vault Files',       value: isManager ? files.length : myFiles.length, color: '#4f46e5' },
          { label: 'Total Size',        value: formatBytes((isManager ? files : myFiles).reduce((s, f) => s + (f.size_bytes || 0), 0)), color: '#8b5cf6' },
          { label: 'Pending Approvals', value: pendingCount,        color: pendingCount > 0 ? '#ca8a04' : '#16a34a' },
          { label: 'My Requests',       value: myRequests.length,   color: '#0891b2' },
        ].map(s => (
          <div key={s.label} style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 12, padding: '14px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
            <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>{s.label}</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: s.color }}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, flexWrap: 'wrap' }}>
        {[
          ...(isManager ? [
            { key: 'vault',     label: 'All Vault Files' },
            { key: 'approvals', label: `Recovery Approvals${pendingCount > 0 ? ` (${pendingCount})` : ''}` },
          ] : []),
          { key: 'my-files',   label: 'My Backed-Up Files' },
          { key: 'my-requests', label: 'My Recovery Requests' },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} style={{
            fontSize: 12, fontWeight: 700,
            color: tab === t.key ? '#4f46e5' : '#888',
            background: tab === t.key ? '#eef2ff' : 'transparent',
            border: tab === t.key ? '1px solid #c7d2fe' : '1px solid transparent',
            borderRadius: 9, padding: '7px 14px', cursor: 'pointer',
          }}>{t.label}</button>
        ))}
        <div style={{ flex: 1 }} />
        {isManager && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#4f46e5', color: '#fff', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            <Upload size={12} />{uploading ? 'Uploading…' : 'Upload File'}
            <input type="file" style={{ display: 'none' }} onChange={upload} disabled={uploading} />
          </label>
        )}
      </div>

      {/* ── Vault Files ── */}
      {tab === 'vault' && (
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
          {loading ? (
            <div style={{ padding: 20 }}>{[...Array(4)].map((_, i) => <div key={i} style={{ height: 40, background: '#f5f5f5', borderRadius: 8, marginBottom: 8 }} />)}</div>
          ) : files.length === 0 ? (
            <div style={{ padding: '48px', textAlign: 'center' }}>
              <Database size={32} style={{ color: '#e0e7ff', margin: '0 auto 12px' }} />
              <p style={{ fontSize: 13, fontWeight: 600, color: '#888' }}>Vault is empty</p>
              <p style={{ fontSize: 12, color: '#bbb' }}>Files backed up by the Electron agent will appear here.</p>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                  {['File', 'Size', 'Modified', 'Actions'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', textAlign: 'left' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {files.map((f, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #f9f9f9' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <FileText size={13} style={{ color: '#4f46e5', flexShrink: 0 }} />
                        <span style={{ fontSize: 12, color: '#333', fontFamily: 'monospace', wordBreak: 'break-all' }}>{f.key}</span>
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>{formatBytes(f.size_bytes)}</td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>{formatDate(f.last_modified)}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button onClick={() => download(f.key)} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600, color: '#4f46e5', background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: 7, padding: '5px 10px', cursor: 'pointer' }}>
                          <Download size={11} /> Download
                        </button>
                        <button onClick={() => setModalFile(f)} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600, color: '#ca8a04', background: '#fefce8', border: '1px solid #fde047', borderRadius: 7, padding: '5px 10px', cursor: 'pointer' }}>
                          <Send size={11} /> Request Recovery
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ── My Backed-Up Files (Employee) ── */}
      {tab === 'my-files' && (
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
          {loading ? (
            <div style={{ padding: 20 }}>{[...Array(4)].map((_, i) => <div key={i} style={{ height: 40, background: '#f5f5f5', borderRadius: 8, marginBottom: 8 }} />)}</div>
          ) : myFiles.length === 0 ? (
            <div style={{ padding: '48px', textAlign: 'center' }}>
              <Database size={32} style={{ color: '#e0e7ff', margin: '0 auto 12px' }} />
              <p style={{ fontSize: 13, fontWeight: 600, color: '#888' }}>No backed-up files</p>
              <p style={{ fontSize: 12, color: '#bbb' }}>Files backed up by the Electron agent will appear here.</p>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                  {['File Name', 'Size', 'Backed Up', 'Action'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', textAlign: 'left' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {myFiles.map((f, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #f9f9f9' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <FileText size={13} style={{ color: '#4f46e5', flexShrink: 0 }} />
                        <span style={{ fontSize: 12, color: '#333', fontWeight: 600 }}>{f.file_name}</span>
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>{formatBytes(f.size_bytes)}</td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>{formatDate(f.created_at)}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <button onClick={() => setModalFile({ key: f.s3_key, file_name: f.file_name })} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600, color: '#ca8a04', background: '#fefce8', border: '1px solid #fde047', borderRadius: 7, padding: '5px 10px', cursor: 'pointer' }}>
                        <Send size={11} /> Request Recovery
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ── Recovery Approvals (Manager) ── */}
      {tab === 'approvals' && (
        <div>
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            {['pending', 'approved', 'rejected'].map(s => (
              <button key={s} onClick={() => setStatusFilter(s)} style={{
                fontSize: 11, fontWeight: 700, textTransform: 'capitalize',
                color: statusFilter === s ? '#4f46e5' : '#888',
                background: statusFilter === s ? '#eef2ff' : '#fafafa',
                border: statusFilter === s ? '1px solid #c7d2fe' : '1px solid #ebebeb',
                borderRadius: 7, padding: '5px 12px', cursor: 'pointer',
              }}>{s}</button>
            ))}
            <button onClick={fetchRequests} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#aaa' }}>
              <RefreshCw size={13} />
            </button>
          </div>

          <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
            {requests.length === 0 ? (
              <div style={{ padding: '48px', textAlign: 'center' }}>
                <Shield size={28} style={{ color: '#e0e7ff', margin: '0 auto 12px' }} />
                <p style={{ fontSize: 13, fontWeight: 600, color: '#888' }}>No {statusFilter} requests</p>
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                    {['#', 'User', 'File', 'Reason', 'Submitted', 'Status', 'Action'].map(h => (
                      <th key={h} style={{ padding: '10px 16px', fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', textAlign: 'left' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {requests.map(r => (
                    <tr key={r.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                      <td style={{ padding: '12px 16px', fontSize: 12, color: '#aaa' }}>#{r.id}</td>
                      <td style={{ padding: '12px 16px', fontSize: 12, fontWeight: 700, color: '#333' }}>{r.user_id}</td>
                      <td style={{ padding: '12px 16px', fontSize: 11, color: '#555', fontFamily: 'monospace', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.file_name}</td>
                      <td style={{ padding: '12px 16px', fontSize: 11, color: '#888', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.reason}</td>
                      <td style={{ padding: '12px 16px', fontSize: 11, color: '#aaa', whiteSpace: 'nowrap' }}>{formatDate(r.created_at)}</td>
                      <td style={{ padding: '12px 16px' }}><StatusBadge status={r.status} /></td>
                      <td style={{ padding: '12px 16px' }}>
                        {r.status === 'pending' ? (
                          <button onClick={() => setReview(r)} style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#4f46e5', border: 'none', borderRadius: 7, padding: '5px 12px', cursor: 'pointer' }}>
                            Review
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, color: '#bbb' }}>{r.reviewed_by || '—'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ── My Recovery Requests (Employee) ── */}
      {tab === 'my-requests' && (
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
          {myRequests.length === 0 ? (
            <div style={{ padding: '48px', textAlign: 'center' }}>
              <HardDrive size={28} style={{ color: '#e0e7ff', margin: '0 auto 12px' }} />
              <p style={{ fontSize: 13, fontWeight: 600, color: '#888' }}>No recovery requests yet</p>
              <p style={{ fontSize: 12, color: '#bbb' }}>Go to "My Backed-Up Files" and click "Request Recovery" on any file.</p>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                  {['#', 'File', 'Reason', 'Submitted', 'Status', 'Note from Manager', 'Download'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', textAlign: 'left' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {myRequests.map(r => (
                  <tr key={r.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#aaa' }}>#{r.id}</td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#333', fontFamily: 'monospace' }}>{r.file_name}</td>
                    <td style={{ padding: '12px 16px', fontSize: 11, color: '#888', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.reason}</td>
                    <td style={{ padding: '12px 16px', fontSize: 11, color: '#aaa', whiteSpace: 'nowrap' }}>{formatDate(r.created_at)}</td>
                    <td style={{ padding: '12px 16px' }}><StatusBadge status={r.status} /></td>
                    <td style={{ padding: '12px 16px', fontSize: 11, color: r.status === 'approved' ? '#16a34a' : r.status === 'rejected' ? '#dc2626' : '#aaa' }}>
                      {r.review_note || '—'}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      {r.status === 'approved' ? (
                        <DownloadLinkButton requestId={r.id} />
                      ) : (
                        <span style={{ fontSize: 11, color: '#ddd' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Modals */}
      {modalFile && (
        <RequestModal
          file={modalFile}
          onClose={() => setModalFile(null)}
          onSuccess={() => { fetchMine(); setTab('my-requests') }}
        />
      )}
      {reviewReq && (
        <ReviewModal
          request={reviewReq}
          onClose={() => setReview(null)}
          onDone={() => fetchRequests()}
        />
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </AppLayout>
  )
}
