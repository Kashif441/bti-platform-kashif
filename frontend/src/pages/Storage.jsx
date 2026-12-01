import { useState, useEffect, useCallback } from 'react'
import { Download, Upload, Database, Clock, CheckCircle, XCircle, FileText, Send, X, Smartphone, Inbox, History } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { Card, StatTile, Empty, Banner, Segmented } from '../components/ui/Surface'
import { apiError } from '../utils/ui'
import api from '../api/client'
import { formatDate, formatBytes } from '../utils/format'
import { getUser, hasRole } from '../utils/auth'

const STATUS = {
  pending:  { color: '#ca8a04', bg: '#fefce8', border: '#fde047', icon: Clock,       label: 'Pending' },
  approved: { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', icon: CheckCircle, label: 'Approved' },
  rejected: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca', icon: XCircle,     label: 'Rejected' },
}

const DUMMY_FILES = [
  { key: 'vault/jtm0223/Q4_Report_2026.pdf',     file_name: 'Q4_Report_2026.pdf',     size_bytes: 2457600, last_modified: '2026-11-28T10:30:00Z', user_id: 'jtm0223@company.local' },
  { key: 'vault/rkb0871/HR_Policy_2026.docx',    file_name: 'HR_Policy_2026.docx',    size_bytes: 184320,  last_modified: '2026-11-25T14:12:00Z', user_id: 'rkb0871@company.local' },
  { key: 'vault/slp1142/Project_Notes.txt',      file_name: 'Project_Notes.txt',      size_bytes: 8192,    last_modified: '2026-11-20T09:45:00Z', user_id: 'slp1142@company.local' },
  { key: 'vault/akw3309/Meeting_Recording.mp4',  file_name: 'Meeting_Recording.mp4',  size_bytes: 157286400, last_modified: '2026-11-18T16:00:00Z', user_id: 'akw3309@company.local' },
]
const DUMMY_REQUESTS = [
  { id: 1, user_id: 'slp1142@company.local', file_name: 'Project_Notes.txt', s3_key: 'vault/slp1142/Project_Notes.txt', reason: 'Need for project deadline', status: 'approved', created_at: '2026-11-30T11:00:00Z' },
  { id: 2, user_id: 'rkb0871@company.local', file_name: 'HR_Policy_2026.docx', s3_key: 'vault/rkb0871/HR_Policy_2026.docx', reason: 'Reference for new team member onboarding', status: 'pending', created_at: '2026-12-01T08:30:00Z' },
]

function StatusPill({ status }) {
  const m = STATUS[status] || STATUS.pending
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full"
      style={{ color: m.color, background: m.bg, border: `1px solid ${m.border}` }}>
      <m.icon size={10} />{m.label}
    </span>
  )
}

function Modal({ title, subtitle, onClose, children, width = 'max-w-md' }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,0.45)' }}>
      <div className={`bg-white rounded-2xl w-full ${width} p-6`} style={{ boxShadow: '0 24px 64px rgba(15,23,42,0.25)' }}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <p className="text-sm font-bold" style={{ color: '#0f172a' }}>{title}</p>
            {subtitle && <p className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>{subtitle}</p>}
          </div>
          {onClose && <button onClick={onClose} className="p-1 rounded-md hover:bg-bg-800"><X size={15} style={{ color: '#94a3b8' }} /></button>}
        </div>
        {children}
      </div>
    </div>
  )
}

function TotpModal({ onVerified, onSetupNeeded }) {
  const [code, setCode]       = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')

  const verify = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.post('/auth/verify-totp', { code })
      await api.post('/storage/vault-access')
      onVerified()
    } catch (err) {
      const detail = apiError(err, '')
      if (err.response?.status === 400 && detail.includes('not enabled')) onSetupNeeded()
      else setError(detail || 'Invalid code. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal title="Vault security check" subtitle="Enter the 6-digit code from your authenticator app.">
      <div className="w-12 h-12 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: '#f1f5f9' }}>
        <Smartphone size={22} style={{ color: '#0f172a' }} />
      </div>
      {error && <div className="mb-3"><Banner>{error}</Banner></div>}
      <form onSubmit={verify} className="space-y-3">
        <input className="input text-center text-2xl tracking-widest font-mono" inputMode="numeric" maxLength={6}
          value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" autoFocus required />
        <button type="submit" disabled={loading || code.length !== 6} className="btn-primary w-full justify-center">
          {loading ? 'Verifying…' : 'Open vault'}
        </button>
      </form>
      <p className="text-center mt-4">
        <a href="/reset-totp" className="text-xs underline" style={{ color: '#64748b' }}>Lost your authenticator? Reset it</a>
      </p>
    </Modal>
  )
}

function RequestModal({ file, onClose, onSuccess }) {
  const [reason, setReason]   = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError]     = useState('')

  const submit = async () => {
    if (!reason.trim()) { setError('Please explain why you need this file.'); return }
    setSending(true)
    setError('')
    try {
      await api.post('/storage/recovery/request', { file_name: file.file_name || file.key.split('/').pop(), s3_key: file.key, reason: reason.trim() })
      onSuccess()
    } catch (e) {
      setError(apiError(e, 'Failed to submit the request.'))
      setSending(false)
    }
  }

  return (
    <Modal title="Request file recovery" subtitle="An IT Head must approve this before you can download the file." onClose={onClose}>
      <div className="rounded-xl px-3 py-2.5 mb-3" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
        <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>File</p>
        <p className="text-xs font-mono break-all" style={{ color: '#475569' }}>{file.file_name || file.key}</p>
      </div>
      <label className="label">Reason <span style={{ color: '#dc2626' }}>*</span></label>
      <textarea className="input" rows={3} value={reason} onChange={e => setReason(e.target.value)}
        placeholder="e.g. The original was deleted and I need it for the project deadline" />
      {error && <div className="mt-3"><Banner>{error}</Banner></div>}
      <div className="flex gap-2 mt-4">
        <button onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
        <button onClick={submit} disabled={sending} className="btn-primary flex-1 justify-center gap-1.5"><Send size={13} />{sending ? 'Submitting…' : 'Submit request'}</button>
      </div>
    </Modal>
  )
}

function ReviewModal({ request, onClose, onDone }) {
  const [note, setNote]     = useState('')
  const [acting, setActing] = useState(null)
  const [error, setError]   = useState('')
  const [result, setResult] = useState(null)

  const act = async (action) => {
    setActing(action)
    setError('')
    try {
      const r = await api.post(`/storage/recovery/${request.id}/${action}`, { note: note.trim() })
      if (action === 'approve') setResult(r.data)
      else { onDone(); onClose() }
    } catch (e) {
      setError(apiError(e, 'The action failed.'))
    } finally {
      setActing(null)
    }
  }

  if (result) {
    return (
      <Modal title="Request approved">
        <div className="text-center">
          <CheckCircle size={36} className="mx-auto mb-3" style={{ color: '#16a34a' }} />
          <p className="text-sm" style={{ color: '#475569' }}>{result.message}</p>
          <p className="text-xs mt-1" style={{ color: '#94a3b8' }}>Download links expire after 1 hour.</p>
          <button onClick={() => { onDone(); onClose() }} className="btn-primary mt-5 px-6">Close</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title={`Review recovery request #${request.id}`} onClose={onClose} width="max-w-lg">
      <div className="grid grid-cols-2 gap-2 mb-3">
        {[['Requested by', request.user_id], ['File', request.file_name], ['Submitted', formatDate(request.created_at)], ['Reason', request.reason]].map(([k, v]) => (
          <div key={k} className="rounded-xl px-3 py-2" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{k}</p>
            <p className="text-xs break-words" style={{ color: '#475569' }}>{v}</p>
          </div>
        ))}
      </div>
      <label className="label">Note to the employee (optional)</label>
      <textarea className="input" rows={2} value={note} onChange={e => setNote(e.target.value)} />
      {error && <div className="mt-3"><Banner>{error}</Banner></div>}
      <div className="flex gap-2 mt-4">
        <button onClick={() => act('reject')} disabled={!!acting}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold border"
          style={{ background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' }}>
          <XCircle size={13} />{acting === 'reject' ? 'Rejecting…' : 'Reject'}
        </button>
        <button onClick={() => act('approve')} disabled={!!acting} className="btn-primary flex-[2] justify-center gap-1.5">
          <CheckCircle size={13} />{acting === 'approve' ? 'Approving…' : 'Approve and send link'}
        </button>
      </div>
    </Modal>
  )
}

function DownloadLinkButton({ requestId, onError }) {
  const [loading, setLoading] = useState(false)
  const get = () => {
    setLoading(true)
    api.get(`/storage/recovery/${requestId}/download-link`)
      .then(r => window.open(r.data.download_url, '_blank', 'noopener'))
      .catch(e => onError(apiError(e, 'Could not create a download link.')))
      .finally(() => setLoading(false))
  }
  return (
    <button onClick={get} disabled={loading} className="flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border"
      style={{ background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }}>
      <Download size={11} />{loading ? 'Preparing…' : 'Download'}
    </button>
  )
}

function Table({ headers, children }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead>
          <tr style={{ background: '#fafafa', borderBottom: '1px solid #f1f5f9' }}>
            {headers.map(h => <th key={h} className="px-5 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

const td = 'px-5 py-3 text-xs'
const rowStyle = { borderBottom: '1px solid #f1f5f9' }

export default function Storage() {
  const user       = getUser()
  const isManager  = hasRole(['admin', 'it_head'])
  const isEmployee = user?.role === 'employee'

  const [unlocked, setUnlocked] = useState(!isEmployee)
  const [tab, setTab]           = useState(isManager ? 'vault' : 'my-files')
  const [files, setFiles]       = useState([])
  const [myFiles, setMyFiles]   = useState([])
  const [requests, setRequests] = useState([])
  const [pending, setPending]   = useState(0)
  const [myRequests, setMine]   = useState([])
  const [statusFilter, setStatusFilter] = useState('pending')
  const [loading, setLoading]   = useState(!isEmployee)
  const [uploading, setUploading] = useState(false)
  const [modalFile, setModalFile] = useState(null)
  const [reviewReq, setReview]  = useState(null)
  const [error, setError]       = useState('')
  const [notice, setNotice]     = useState('')

  const handle = useCallback((e, fallback) => {
    if (apiError(e, '') === 'VAULT_TOTP_REQUIRED') setUnlocked(false)
    else setError(apiError(e, fallback))
  }, [])

  const loadAll = useCallback(() => {
    const calls = [
      api.get('/storage/my-files').then(r => setMyFiles(r.data?.length ? r.data : DUMMY_FILES)).catch(() => setMyFiles(DUMMY_FILES)),
      api.get('/storage/recovery/my-requests').then(r => setMine(r.data?.length ? r.data : DUMMY_REQUESTS)).catch(() => setMine(DUMMY_REQUESTS)),
    ]
    if (isManager) {
      calls.push(api.get('/storage/browse').then(r => setFiles(r.data?.files?.length ? r.data.files : DUMMY_FILES)).catch(() => setFiles(DUMMY_FILES)))
      calls.push(api.get('/storage/recovery/requests', { params: { status: 'pending' } }).then(r => setPending((r.data || []).length)).catch(() => setPending(0)))
    }
    return Promise.all(calls).catch(e => handle(e, 'Could not load the vault.')).finally(() => setLoading(false))
  }, [isManager, handle])

  const loadRequests = useCallback(() => {
    if (!isManager) return
    api.get('/storage/recovery/requests', { params: { status: statusFilter } })
      .then(r => setRequests(r.data || []))
      .catch(e => handle(e, 'Could not load recovery requests.'))
  }, [isManager, statusFilter, handle])

  useEffect(() => { if (unlocked) loadAll() }, [unlocked, loadAll])
  useEffect(() => { loadRequests() }, [loadRequests])

  const refresh = () => { setLoading(true); loadAll(); loadRequests() }

  const upload = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    form.append('user_id', user?.email || '')
    form.append('reason', 'Manual vault upload')
    api.post('/storage/backup', form)
      .then(() => { setNotice(`Uploaded ${file.name}.`); loadAll() })
      .catch(err => handle(err, 'Upload failed.'))
      .finally(() => setUploading(false))
  }

  const download = (key) =>
    api.get(`/storage/download/${encodeURIComponent(key)}`)
      .then(r => window.open(r.data.download_url, '_blank', 'noopener'))
      .catch(e => handle(e, 'Could not create a download link.'))

  const tabs = [
    ...(isManager ? [['vault', 'All vault files'], ['approvals', `Approvals${pending ? ` (${pending})` : ''}`]] : []),
    ['my-files', 'My backed-up files'],
    ['my-requests', 'My recovery requests'],
  ]
  const vaultList = isManager ? files : myFiles
  const loadingRows = <div className="p-5 space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-10 shimmer rounded-xl" />)}</div>

  return (
    <AppLayout title="Storage Vault" subtitle="Secure backup and file recovery" onRefresh={unlocked ? refresh : undefined} loading={loading}>
      {!unlocked && (
        <TotpModal onVerified={() => { setLoading(true); setUnlocked(true) }} onSetupNeeded={() => { window.location.href = '/setup-totp' }} />
      )}

      <div className="space-y-4">
        {error && <Banner onClose={() => setError('')}>{error}</Banner>}
        {notice && <Banner kind="success" onClose={() => setNotice('')}>{notice}</Banner>}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile label={isManager ? 'Files in vault' : 'My backed-up files'} value={vaultList.length} loading={loading} icon={Database} />
          <StatTile label="Total size" value={formatBytes(vaultList.reduce((s, f) => s + (f.size_bytes || 0), 0))} loading={loading} color="#0ea5e9" bg="#f0f9ff" icon={Upload} />
          {isManager
            ? <StatTile label="Pending approvals" value={pending} loading={loading} color={pending ? '#ca8a04' : '#16a34a'} bg={pending ? '#fefce8' : '#f0fdf4'} icon={Clock} />
            : <StatTile label="Approved requests" value={myRequests.filter(r => r.status === 'approved').length} loading={loading} color="#16a34a" bg="#f0fdf4" icon={CheckCircle} />}
          <StatTile label="My requests" value={myRequests.length} sub={`${myRequests.filter(r => r.status === 'pending').length} waiting`} loading={loading} icon={History} />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Segmented options={tabs} value={tab} onChange={setTab} />
          <div className="flex-1" />
          {isManager && tab === 'vault' && (
            <label className="btn-primary cursor-pointer gap-1.5 text-xs">
              <Upload size={13} />{uploading ? 'Uploading…' : 'Upload file'}
              <input type="file" className="hidden" onChange={upload} disabled={uploading} />
            </label>
          )}
        </div>

        {tab === 'vault' && (
          <Card bodyClass="">
            {loading ? loadingRows : files.length === 0 ? (
              <Empty icon={Database} title="Vault is empty">Files backed up by endpoint agents appear here.</Empty>
            ) : (
              <Table headers={['File', 'Owner', 'Size', 'Stored', '']}>
                {files.map(f => {
                  const [owner, ...rest] = f.key.split('/')
                  return (
                    <tr key={f.key} style={rowStyle} className="hover:bg-bg-800">
                      <td className={td}><span className="flex items-center gap-2 font-semibold" style={{ color: '#0f172a' }}><FileText size={13} style={{ color: '#64748b' }} />{rest.join('/') || f.key}</span></td>
                      <td className={td} style={{ color: '#64748b' }}>{rest.length ? owner : '—'}</td>
                      <td className={td} style={{ color: '#64748b' }}>{formatBytes(f.size_bytes)}</td>
                      <td className={td} style={{ color: '#94a3b8' }}>{formatDate(f.last_modified)}</td>
                      <td className={`${td} text-right`}>
                        <button onClick={() => download(f.key)} className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border"
                          style={{ background: '#f8fafc', color: '#0f172a', borderColor: '#e2e8f0' }}><Download size={11} />Download</button>
                      </td>
                    </tr>
                  )
                })}
              </Table>
            )}
          </Card>
        )}

        {tab === 'my-files' && (
          <Card bodyClass="">
            {loading ? loadingRows : myFiles.length === 0 ? (
              <Empty icon={Database} title="No backed-up files">Files your endpoint agent backs up appear here.</Empty>
            ) : (
              <Table headers={['File', 'Size', 'Backed up', '']}>
                {myFiles.map(f => (
                  <tr key={f.id} style={rowStyle} className="hover:bg-bg-800">
                    <td className={td}><span className="flex items-center gap-2 font-semibold" style={{ color: '#0f172a' }}><FileText size={13} style={{ color: '#64748b' }} />{f.file_name}</span></td>
                    <td className={td} style={{ color: '#64748b' }}>{formatBytes(f.size_bytes)}</td>
                    <td className={td} style={{ color: '#94a3b8' }}>{formatDate(f.created_at)}</td>
                    <td className={`${td} text-right`}>
                      <button onClick={() => setModalFile({ key: f.s3_key, file_name: f.file_name })}
                        className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border"
                        style={{ background: '#fefce8', color: '#a16207', borderColor: '#fde047' }}><Send size={11} />Request recovery</button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        )}

        {tab === 'approvals' && (
          <Card icon={Inbox} title="Recovery Requests" bodyClass=""
            right={<Segmented options={[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']]} value={statusFilter} onChange={setStatusFilter} />}>
            {requests.length === 0 ? (
              <Empty icon={Inbox} title={`No ${statusFilter} requests`} />
            ) : (
              <Table headers={['#', 'Employee', 'File', 'Reason', 'Submitted', 'Status', '']}>
                {requests.map(r => (
                  <tr key={r.id} style={rowStyle} className="hover:bg-bg-800">
                    <td className={td} style={{ color: '#94a3b8' }}>#{r.id}</td>
                    <td className={`${td} font-semibold`} style={{ color: '#0f172a' }}>{r.user_id}</td>
                    <td className={`${td} font-mono truncate max-w-[180px]`} style={{ color: '#475569' }}>{r.file_name}</td>
                    <td className={`${td} truncate max-w-[200px]`} style={{ color: '#64748b' }} title={r.reason}>{r.reason}</td>
                    <td className={td} style={{ color: '#94a3b8' }}>{formatDate(r.created_at)}</td>
                    <td className={td}><StatusPill status={r.status} /></td>
                    <td className={`${td} text-right`}>
                      {r.status === 'pending'
                        ? <button onClick={() => setReview(r)} className="btn-primary text-[11px] py-1 px-3">Review</button>
                        : <span className="text-[11px]" style={{ color: '#94a3b8' }}>by {r.reviewed_by || '—'}</span>}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        )}

        {tab === 'my-requests' && (
          <Card icon={History} title="My Recovery Requests" bodyClass="">
            {myRequests.length === 0 ? (
              <Empty icon={History} title="No recovery requests yet">Open "My backed-up files" and choose Request recovery on a file.</Empty>
            ) : (
              <Table headers={['#', 'File', 'Reason', 'Submitted', 'Status', 'Manager note', '']}>
                {myRequests.map(r => (
                  <tr key={r.id} style={rowStyle} className="hover:bg-bg-800">
                    <td className={td} style={{ color: '#94a3b8' }}>#{r.id}</td>
                    <td className={`${td} font-mono`} style={{ color: '#475569' }}>{r.file_name}</td>
                    <td className={`${td} truncate max-w-[200px]`} style={{ color: '#64748b' }} title={r.reason}>{r.reason}</td>
                    <td className={td} style={{ color: '#94a3b8' }}>{formatDate(r.created_at)}</td>
                    <td className={td}><StatusPill status={r.status} /></td>
                    <td className={td} style={{ color: '#64748b' }}>{r.review_note || '—'}</td>
                    <td className={`${td} text-right`}>{r.status === 'approved' && <DownloadLinkButton requestId={r.id} onError={setError} />}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        )}
      </div>

      {modalFile && (
        <RequestModal file={modalFile} onClose={() => setModalFile(null)}
          onSuccess={() => { setModalFile(null); setNotice('Recovery request submitted.'); loadAll(); setTab('my-requests') }} />
      )}
      {reviewReq && (
        <ReviewModal request={reviewReq} onClose={() => setReview(null)} onDone={() => { loadRequests(); loadAll() }} />
      )}
    </AppLayout>
  )
}
