import { useState, useEffect } from 'react'
import { Download, Upload, Database, HardDrive } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import { Table, Th, Td, Tr } from '../components/ui/Table'
import EmptyState from '../components/ui/EmptyState'
import api from '../api/client'
import { formatDate, formatBytes } from '../utils/format'

export default function Storage() {
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)

  const fetchFiles = () => {
    api.get('/storage/browse', { headers: { 'X-User-Role': 'hod' } })
      .then(r => setFiles(r.data.files || []))
      .catch(() => setFiles([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    let cancelled = false
    api.get('/storage/browse', { headers: { 'X-User-Role': 'hod' } })
      .then(r => { if (!cancelled) { setFiles(r.data.files || []); setLoading(false) } })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const download = (key) => {
    api.get(`/storage/download/${encodeURIComponent(key)}`, { headers: { 'X-User-Role': 'hod' } })
      .then(r => window.open(r.data.download_url))
      .catch(() => {})
  }

  const upload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    form.append('user_id', 'manual_upload')
    form.append('reason', 'Manual vault upload')
    api.post('/storage/backup', form)
      .then(() => fetchFiles())
      .catch(() => {})
      .finally(() => setUploading(false))
  }

  return (
    <AppLayout title="Storage Vault" subtitle="Encrypted S3 backup management" onRefresh={fetchFiles} loading={loading}>
      <PageHeader title="Campus Secure Cloud Storage"
        actions={
          <label className="btn-primary cursor-pointer gap-2">
            <Upload size={14} />{uploading ? 'Uploading...' : 'Upload File'}
            <input type="file" className="hidden" onChange={upload} disabled={uploading} />
          </label>
        }
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        {[
          { icon: Database, label: 'Total Files', value: files.length, color: '#3b82f6' },
          { icon: HardDrive, label: 'Total Size', value: formatBytes(files.reduce((s,f) => s + (f.size_bytes||0), 0)), color: '#8b5cf6' },
          { icon: HardDrive, label: 'Bucket', value: 'bti-backups', color: '#06b6d4' },
        ].map(({ icon: Icon, label, value, color }) => (
          <div key={label} className="stat-card">
            <div className="p-2 rounded-lg w-fit" style={{ background: `${color}15`, border: `1px solid ${color}25` }}>
              <Icon size={14} style={{ color }} />
            </div>
            <p className="text-xl font-bold text-text-primary mt-2">{value}</p>
            <p className="text-xs text-text-secondary">{label}</p>
          </div>
        ))}
      </div>
      <div className="card">
        {loading ? <div className="p-6 space-y-2">{Array.from({length:4}).map((_,i)=><div key={i} className="h-8 shimmer rounded"/>)}</div>
        : files.length === 0 ? <EmptyState icon="📦" title="Vault is empty" message="Upload your first backup file." />
        : (
          <Table minWidth="600px">
            <thead><tr className="border-b border-border">
              <Th>File Key</Th><Th>Size</Th><Th>Modified</Th><Th>ETag</Th><Th></Th>
            </tr></thead>
            <tbody>
              {files.map((f, i) => (
                <Tr key={i}>
                  <Td><span className="font-mono text-xs text-text-primary break-all">{f.key}</span></Td>
                  <Td><span className="text-text-muted text-xs">{formatBytes(f.size_bytes)}</span></Td>
                  <Td><span className="text-text-muted text-xs">{formatDate(f.last_modified)}</span></Td>
                  <Td><span className="font-mono text-[10px] text-text-muted">{f.etag?.substring(0,12)}…</span></Td>
                  <Td>
                    <button onClick={() => download(f.key)} className="btn-ghost p-1.5 gap-1 text-xs">
                      <Download size={13}/> Download
                    </button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </AppLayout>
  )
}
