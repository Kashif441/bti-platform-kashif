import { useState, useEffect, useRef } from 'react'
import {
  Wifi, WifiOff, Upload, Send, RefreshCw, CheckCircle,
  AlertCircle, ChevronDown, ChevronUp, Plug
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'

const CONNECTORS = [
  {
    id: 'vpn',
    label: 'VPN / Active Directory',
    description: 'Authentication logs, remote access, login anomalies',
    color: '#4f46e5',
    bg: '#eef2ff',
    border: '#c7d2fe',
    fields: [
      { key: 'user_id',        label: 'User ID',         placeholder: 'e.g. ahmed',        required: true },
      { key: 'ip',             label: 'IP Address',      placeholder: 'e.g. 192.168.1.50' },
      { key: 'status',         label: 'Status',          placeholder: 'success / failed',  type: 'select', options: ['success', 'failed', 'timeout'] },
      { key: 'off_hours',      label: 'After Hours',     type: 'select', options: ['false', 'true'] },
      { key: 'bytes_in',       label: 'Bytes In',        placeholder: '0',                 type: 'number' },
      { key: 'bytes_out',      label: 'Bytes Out',       placeholder: '0',                 type: 'number' },
      { key: 'duration_seconds', label: 'Duration (s)', placeholder: '0',                  type: 'number' },
    ],
  },
  {
    id: 'gitlab',
    label: 'GitLab / Code Repository',
    description: 'Code commits, clones, push events, branch activity',
    color: '#e24329',
    bg: '#fff5f5',
    border: '#fecaca',
    fields: [
      { key: 'user_id',   label: 'User ID',       placeholder: 'e.g. zara',    required: true },
      { key: 'repo',      label: 'Repository',    placeholder: 'org/repo-name' },
      { key: 'commits',   label: 'Commits',       placeholder: '1',            type: 'number' },
      { key: 'clones',    label: 'Clones',        placeholder: '0',            type: 'number' },
      { key: 'ref',       label: 'Branch',        placeholder: 'main' },
      { key: 'off_hours', label: 'After Hours',   type: 'select', options: ['false', 'true'] },
      { key: 'bytes',     label: 'Bytes',         placeholder: '0',            type: 'number' },
    ],
  },
  {
    id: 'gdrive',
    label: 'Google Drive',
    description: 'File downloads, uploads, shares, folder access',
    color: '#0f9d58',
    bg: '#f0fdf4',
    border: '#bbf7d0',
    fields: [
      { key: 'user_id',    label: 'User ID',      placeholder: 'e.g. bilal',   required: true },
      { key: 'file',       label: 'File / Path',  placeholder: 'Payroll_Q3.xlsx' },
      { key: 'action',     label: 'Action',       type: 'select', options: ['download', 'upload', 'share', 'view', 'delete'] },
      { key: 'copies',     label: 'Copies',       placeholder: '0',            type: 'number' },
      { key: 'size',       label: 'File Size (bytes)', placeholder: '0',       type: 'number' },
      { key: 'asset_tier', label: 'Asset Tier',   type: 'select', options: ['TIER1', 'TIER2', 'TIER3', 'TIER4'] },
    ],
  },
  {
    id: 'jira',
    label: 'Jira',
    description: 'Ticket updates, project access, issue activity',
    color: '#0052cc',
    bg: '#eff6ff',
    border: '#bfdbfe',
    fields: [
      { key: 'user_id',  label: 'User ID',     placeholder: 'e.g. sara',     required: true },
      { key: 'resource', label: 'Project Key', placeholder: 'e.g. PROJ-123' },
      { key: 'action',   label: 'Action',      type: 'select', options: ['view', 'edit', 'delete', 'export', 'comment'] },
      { key: 'bytes',    label: 'Bytes',        placeholder: '0',             type: 'number' },
    ],
  },
  {
    id: 'slack',
    label: 'Slack',
    description: 'Messages, file shares, channel joins, DM activity',
    color: '#4a154b',
    bg: '#fdf4ff',
    border: '#e9d5ff',
    fields: [
      { key: 'user_id',   label: 'User ID',    placeholder: 'e.g. kashif',   required: true },
      { key: 'channel',   label: 'Channel',    placeholder: '#general' },
      { key: 'messages',  label: 'Messages',   placeholder: '1',             type: 'number' },
      { key: 'action',    label: 'Action',     type: 'select', options: ['message', 'file_share', 'channel_join', 'dm', 'export'] },
      { key: 'bytes',     label: 'Bytes',      placeholder: '0',             type: 'number' },
    ],
  },
]

function StatusBadge({ online }) {
  return (
    <span style={{
      display: 'flex', alignItems: 'center', gap: 5,
      fontSize: 11, fontWeight: 700,
      color: online ? '#16a34a' : '#dc2626',
      background: online ? '#f0fdf4' : '#fef2f2',
      border: `1px solid ${online ? '#bbf7d0' : '#fecaca'}`,
      borderRadius: 99, padding: '3px 10px',
    }}>
      {online
        ? <><CheckCircle size={10} /> Online</>
        : <><AlertCircle size={10} /> Offline</>
      }
    </span>
  )
}

function ConnectorCard({ connector, globalStatus }) {
  const [expanded, setExpanded] = useState(false)
  const [form, setForm] = useState({})
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState(null)

  const isOnline = globalStatus?.connectors?.[connector.id] === 'online'

  const setField = (key, val) => setForm(f => ({ ...f, [key]: val }))

  const send = async () => {
    const required = connector.fields.filter(f => f.required)
    for (const f of required) {
      if (!form[f.key]?.trim()) {
        setResult({ ok: false, msg: `${f.label} is required.` })
        return
      }
    }
    setSending(true)
    setResult(null)
    try {
      const payload = { ...form }
      // convert booleans and numbers
      connector.fields.forEach(f => {
        if (f.type === 'number' && payload[f.key]) payload[f.key] = Number(payload[f.key])
        if (f.key === 'off_hours') payload[f.key] = payload[f.key] === 'true'
      })
      const res = await api.post(`/ingestion/logs/${connector.id}`, payload)
      setResult({ ok: true, msg: `Accepted — Event ID #${res.data.event_id}` })
      setForm({})
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || 'Failed to send event.' })
    } finally {
      setSending(false)
    }
  }

  return (
    <div style={{
      border: `1px solid ${expanded ? connector.border : '#ebebeb'}`,
      borderRadius: 14, background: '#fff', overflow: 'hidden',
      boxShadow: '0 1px 3px rgba(0,0,0,.04)',
      transition: 'border-color .15s',
    }}>
      {/* Header */}
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '16px 18px', cursor: 'pointer' }}
        onClick={() => setExpanded(e => !e)}
      >
        <div style={{
          width: 38, height: 38, borderRadius: 10, flexShrink: 0,
          background: connector.bg, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {isOnline
            ? <Wifi size={16} style={{ color: connector.color }} />
            : <WifiOff size={16} style={{ color: '#dc2626' }} />
          }
        </div>

        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#111', marginBottom: 2 }}>{connector.label}</p>
          <p style={{ fontSize: 11, color: '#888' }}>{connector.description}</p>
        </div>

        <StatusBadge online={isOnline} />
        {expanded
          ? <ChevronUp size={14} style={{ color: '#aaa', flexShrink: 0 }} />
          : <ChevronDown size={14} style={{ color: '#aaa', flexShrink: 0 }} />
        }
      </div>

      {/* Expanded form */}
      {expanded && (
        <div style={{ borderTop: '1px solid #f5f5f5', padding: '16px 18px', background: '#fafafa' }}>
          <p style={{ fontSize: 11, fontWeight: 600, color: '#888', marginBottom: 12 }}>
            Inject a test event into the pipeline via this connector
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10, marginBottom: 14 }}>
            {connector.fields.map(f => (
              <div key={f.key}>
                <label style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', display: 'block', marginBottom: 4 }}>
                  {f.label}{f.required && <span style={{ color: '#dc2626' }}> *</span>}
                </label>
                {f.type === 'select' ? (
                  <select
                    value={form[f.key] || ''}
                    onChange={e => setField(f.key, e.target.value)}
                    style={{
                      width: '100%', border: '1.5px solid #ebebeb', borderRadius: 8,
                      padding: '7px 10px', fontSize: 12, background: '#fff', outline: 'none',
                    }}
                  >
                    <option value="">Select…</option>
                    {f.options.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.type === 'number' ? 'number' : 'text'}
                    placeholder={f.placeholder || ''}
                    value={form[f.key] || ''}
                    onChange={e => setField(f.key, e.target.value)}
                    style={{
                      width: '100%', border: '1.5px solid #ebebeb', borderRadius: 8,
                      padding: '7px 10px', fontSize: 12, outline: 'none', boxSizing: 'border-box',
                    }}
                    onFocus={e => e.target.style.borderColor = connector.color}
                    onBlur={e => e.target.style.borderColor = '#ebebeb'}
                  />
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={send}
              disabled={sending}
              style={{
                display: 'flex', alignItems: 'center', gap: 7,
                background: sending ? '#e0e7ff' : connector.color,
                color: sending ? '#a5b4fc' : '#fff',
                border: 'none', borderRadius: 9, padding: '9px 18px',
                fontSize: 12, fontWeight: 700, cursor: sending ? 'not-allowed' : 'pointer',
              }}
            >
              {sending
                ? <span style={{ width: 12, height: 12, border: '2px solid #a5b4fc', borderTopColor: '#4f46e5', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.7s linear infinite' }} />
                : <Send size={12} />
              }
              Send Event
            </button>

            {result && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 6,
                fontSize: 12, fontWeight: 600,
                color: result.ok ? '#16a34a' : '#dc2626',
              }}>
                {result.ok ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                {result.msg}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function FileUploadCard({ onUpload }) {
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)
  const [source, setSource] = useState('')
  const fileRef = useRef()

  const doUpload = async (file) => {
    if (!file) return
    if (!file.name.endsWith('.csv') && !file.name.endsWith('.json')) {
      setResult({ ok: false, msg: 'Only .csv or .json files accepted.' })
      return
    }
    setUploading(true)
    setResult(null)
    try {
      const form = new FormData()
      form.append('file', file)
      if (source) form.append('source', source)
      const res = await api.post('/ingestion/upload', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setResult({ ok: true, msg: `Imported ${res.data.accepted} events (${res.data.skipped} skipped)` })
      onUpload && onUpload()
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || 'Upload failed.' })
    } finally {
      setUploading(false)
    }
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    doUpload(file)
  }

  return (
    <div style={{
      border: '1px solid #ebebeb', borderRadius: 14, background: '#fff',
      padding: '18px', boxShadow: '0 1px 3px rgba(0,0,0,.04)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <div style={{ width: 38, height: 38, borderRadius: 10, background: '#f0fdf4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Upload size={16} style={{ color: '#16a34a' }} />
        </div>
        <div>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#111' }}>Bulk Log Upload</p>
          <p style={{ fontSize: 11, color: '#888' }}>Upload CSV or JSON log file to ingest into the pipeline</p>
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <label style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', display: 'block', marginBottom: 4 }}>
          Source Tag (optional)
        </label>
        <select
          value={source}
          onChange={e => setSource(e.target.value)}
          style={{ border: '1.5px solid #ebebeb', borderRadius: 8, padding: '7px 10px', fontSize: 12, background: '#fff', outline: 'none', width: 200 }}
        >
          <option value="">Auto-detect</option>
          <option value="vpn">VPN</option>
          <option value="gitlab">GitLab</option>
          <option value="gdrive">Google Drive</option>
          <option value="jira">Jira</option>
          <option value="slack">Slack</option>
          <option value="cert">CERT Dataset</option>
        </select>
      </div>

      <div
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => fileRef.current?.click()}
        style={{
          border: `2px dashed ${dragging ? '#4f46e5' : '#e0e7ff'}`,
          borderRadius: 12, padding: '32px 20px', textAlign: 'center',
          background: dragging ? '#eef2ff' : '#fafafe',
          cursor: 'pointer', transition: 'all .15s',
        }}
      >
        <Upload size={24} style={{ color: dragging ? '#4f46e5' : '#c7d2fe', margin: '0 auto 10px' }} />
        <p style={{ fontSize: 13, fontWeight: 600, color: dragging ? '#4f46e5' : '#888' }}>
          {uploading ? 'Uploading…' : 'Drop CSV / JSON here or click to browse'}
        </p>
        <p style={{ fontSize: 11, color: '#bbb', marginTop: 4 }}>Supports CERT v4.2 format and generic log exports</p>
        <input ref={fileRef} type="file" accept=".csv,.json" style={{ display: 'none' }}
          onChange={e => doUpload(e.target.files[0])} />
      </div>

      {result && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, marginTop: 12,
          fontSize: 12, fontWeight: 600, color: result.ok ? '#16a34a' : '#dc2626',
        }}>
          {result.ok ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
          {result.msg}
        </div>
      )}
    </div>
  )
}

export default function Connectors() {
  const [status, setStatus] = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const fetchStatus = async () => {
    setRefreshing(true)
    try {
      const res = await api.get('/ingestion/status')
      setStatus(res.data)
    } catch {
      setStatus(null)
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => { fetchStatus() }, [])

  const onlineCount = status
    ? Object.values(status.connectors || {}).filter(v => v === 'online').length
    : 0

  return (
    <AppLayout title="Data Connectors" subtitle="Connect log sources and inject events into the pipeline">

      {/* Stats bar */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
        gap: 12, marginBottom: 20,
      }}>
        {[
          { label: 'Connectors Online', value: `${onlineCount} / 5`, color: '#16a34a' },
          { label: 'Events Today',      value: status?.events_processed_today ?? '—', color: '#4f46e5' },
          { label: 'Total Events',      value: status?.total_events ?? '—', color: '#0891b2' },
          { label: 'Pipeline',          value: status?.pipeline === 'running' ? 'Running' : 'Stopped', color: status?.pipeline === 'running' ? '#16a34a' : '#dc2626' },
        ].map(s => (
          <div key={s.label} style={{
            background: '#fff', border: '1px solid #ebebeb', borderRadius: 12,
            padding: '14px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.04)',
          }}>
            <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>{s.label}</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: s.color }}>{s.value}</p>
          </div>
        ))}

        <div style={{
          background: '#fff', border: '1px solid #ebebeb', borderRadius: 12,
          padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 1px 3px rgba(0,0,0,.04)', cursor: 'pointer',
        }}
          onClick={fetchStatus}
        >
          <div style={{ textAlign: 'center' }}>
            <RefreshCw size={18} style={{ color: refreshing ? '#4f46e5' : '#aaa', margin: '0 auto 6px', animation: refreshing ? 'spin 0.7s linear infinite' : 'none' }} />
            <p style={{ fontSize: 11, fontWeight: 600, color: '#888' }}>Refresh</p>
          </div>
        </div>
      </div>

      {/* Connector cards */}
      <div style={{ marginBottom: 16 }}>
        <p style={{ fontSize: 11, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>
          <Plug size={11} style={{ display: 'inline', marginRight: 6 }} />
          Live Connectors — click to expand and send a test event
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {CONNECTORS.map(c => (
            <ConnectorCard key={c.id} connector={c} globalStatus={status} />
          ))}
        </div>
      </div>

      {/* File upload */}
      <FileUploadCard onUpload={fetchStatus} />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </AppLayout>
  )
}
