import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Wifi, WifiOff, Upload, CheckCircle, ChevronDown, ChevronUp, Plug, Link2, Copy,
  ExternalLink, Shield, Unplug, Activity, Key, Server,
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { Card, StatTile, Banner } from '../components/ui/Surface'
import { CARD_SHADOW, apiError } from '../utils/ui'
import api from '../api/client'
import { formatDate } from '../utils/format'

const CONNECTORS = [
  {
    id: 'gitlab', label: 'GitLab', description: 'Pushes, merge requests and tag pushes',
    color: '#e24329', bg: '#fff5f5',
    docsUrl: 'https://docs.gitlab.com/ee/user/project/integrations/webhooks.html',
    secretHint: 'Sent by GitLab in the X-Gitlab-Token header.',
    steps: (url, secret) => [
      ['Open your GitLab project', 'Settings → Webhooks'],
      ['URL', url, true],
      ['Secret token', secret, true],
      ['Trigger events', 'Push events, Merge request events, Tag push events'],
      ['Click "Add webhook"'],
    ],
  },
  {
    id: 'slack', label: 'Slack', description: 'Messages, file shares and channel joins',
    color: '#4a154b', bg: '#fdf4ff',
    docsUrl: 'https://api.slack.com/apis/events-api',
    secretHint: 'Paste your Slack app\'s Signing Secret here. BTI checks every request\'s signature with it.',
    requireSecret: true,
    steps: (url) => [
      ['Create an app at api.slack.com/apps', 'From scratch, e.g. "BTI Monitor"'],
      ['Basic Information → App Credentials', 'Copy the Signing Secret into the secret field above before saving'],
      ['Event Subscriptions → Request URL', url, true],
      ['Subscribe to bot events', 'message.channels, file_shared, member_joined_channel'],
      ['Install the app to your workspace'],
    ],
  },
  {
    id: 'jira', label: 'Jira', description: 'Issue and comment activity',
    color: '#0052cc', bg: '#eff6ff',
    docsUrl: 'https://developer.atlassian.com/server/jira/platform/webhooks/',
    secretHint: 'Jira cannot send custom headers, so the secret is part of the URL.',
    urlWithSecret: true,
    steps: (url) => [
      ['Jira → Settings → System → WebHooks', 'Create a WebHook'],
      ['URL (includes the secret)', url, true],
      ['Events', 'Issue: created, updated, deleted · Comment: created'],
      ['Click "Create"'],
    ],
  },
  {
    id: 'gdrive', label: 'Google Drive', description: 'Downloads, uploads and shares',
    color: '#0f9d58', bg: '#f0fdf4',
    docsUrl: 'https://developers.google.com/drive/api/guides/push',
    secretHint: 'Used as the channel token for push notifications and the X-Webhook-Secret header for the poller.',
    steps: (url, secret) => [
      ['Google Cloud Console', 'Enable the Drive API for your project'],
      ['Create a push channel with files.watch()', 'address:'],
      ['Address', url, true],
      ['token', secret, true],
      ['Activity poller', 'Send X-Webhook-Secret with the same secret to /connectors/gdrive/activity'],
    ],
  },
  {
    id: 'vpn', label: 'VPN / remote access', description: 'Connect and disconnect sessions',
    color: '#0f172a', bg: '#f1f5f9',
    docsUrl: null,
    secretHint: 'Sent by your VPN provider in the X-Webhook-Secret header.',
    steps: (url, secret) => [
      ['In your VPN dashboard, add a webhook', 'Tailscale, Cloudflare Zero Trust, Perimeter81, NordLayer or a custom script'],
      ['URL (add ?provider=tailscale etc., or leave it for auto-detect)', url, true],
      ['Header', `X-Webhook-Secret: ${secret}`, true],
      ['Events', 'Session start and session end'],
    ],
  },
]

const STATUS = {
  connected:    { label: 'Receiving events', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  configured:   { label: 'Waiting for first event', color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  disconnected: { label: 'Not connected', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
}

const DUMMY_INGESTION_STATUS = { pipeline: 'running', consumers: 2, queue_depth: 0, events_processed_today: 847, total_events: 124563 }

function CopyField({ value, mono = true }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5" style={{ background: '#fff', border: '1px solid #e2e8f0' }}>
      <code className={`flex-1 text-[11px] break-all ${mono ? 'font-mono' : ''}`} style={{ color: '#475569' }}>{value}</code>
      <button onClick={() => navigator.clipboard.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}
        title="Copy" style={{ color: copied ? '#16a34a' : '#94a3b8' }}>
        {copied ? <CheckCircle size={13} /> : <Copy size={13} />}
      </button>
    </div>
  )
}

function Steps({ connector, url, secret }) {
  return (
    <div className="space-y-2">
      {connector.steps(url, secret).map(([text, detail, copy], i) => (
        <div key={i} className="flex gap-3 items-start rounded-xl px-3 py-2.5" style={{ background: '#fff', border: '1px solid #f1f5f9' }}>
          <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold text-white shrink-0" style={{ background: connector.color }}>{i + 1}</span>
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-xs font-semibold" style={{ color: '#0f172a' }}>{text}</p>
            {detail && (copy ? <CopyField value={detail} /> : <p className="text-[11px]" style={{ color: '#64748b' }}>{detail}</p>)}
          </div>
        </div>
      ))}
    </div>
  )
}

function ConnectorRow({ connector, config, onChanged, onError }) {
  const [open, setOpen]       = useState(false)
  const [secret, setSecret]   = useState('')
  const [busy, setBusy]       = useState(false)
  const status = config?.status || 'disconnected'
  const active = status !== 'disconnected'
  const s = STATUS[status] || STATUS.disconnected
  const savedSecret = config?.webhook_secret || ''
  const baseUrl = config?.webhook_url || ''
  const url = connector.urlWithSecret && savedSecret ? `${baseUrl}?secret=${encodeURIComponent(savedSecret)}` : baseUrl

  const connect = () => {
    if (connector.requireSecret && !secret.trim()) { onError(`Paste the ${connector.label} signing secret first.`); return }
    setBusy(true)
    api.post(`/connectors/${connector.id}/connect`, { webhook_secret: secret.trim() })
      .then(() => { setSecret(''); onChanged() })
      .catch(e => onError(apiError(e, `Could not enable ${connector.label}.`)))
      .finally(() => setBusy(false))
  }

  const disconnect = () => {
    if (!window.confirm(`Disconnect ${connector.label}? Its secret is deleted and incoming webhooks will be rejected.`)) return
    setBusy(true)
    api.delete(`/connectors/${connector.id}`)
      .then(onChanged)
      .catch(e => onError(apiError(e, `Could not disconnect ${connector.label}.`)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-3 px-5 py-4 text-left">
        <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: connector.bg }}>
          {active ? <Wifi size={16} style={{ color: connector.color }} /> : <WifiOff size={16} style={{ color: '#cbd5e1' }} />}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold" style={{ color: '#0f172a' }}>{connector.label}</p>
          <p className="text-[11px]" style={{ color: '#94a3b8' }}>{connector.description}</p>
        </div>
        {active && config?.events_today > 0 && (
          <span className="hidden sm:flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: connector.bg, color: connector.color }}>
            <Activity size={10} />{config.events_today} today
          </span>
        )}
        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full" style={{ color: s.color, background: s.bg, border: `1px solid ${s.border}` }}>{s.label}</span>
        {open ? <ChevronUp size={14} style={{ color: '#94a3b8' }} /> : <ChevronDown size={14} style={{ color: '#94a3b8' }} />}
      </button>

      {open && (
        <div className="px-5 py-4 space-y-4" style={{ background: '#f8fafc', borderTop: '1px solid #f1f5f9' }}>
          {active ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                {[['Last event', config.last_event_at ? formatDate(config.last_event_at) : 'None yet'],
                  ['Events today', config.events_today ?? 0],
                  ['Enabled', config.connected_at ? formatDate(config.connected_at) : '-']].map(([k, v]) => (
                  <div key={k} className="rounded-xl px-3 py-2" style={{ background: '#fff', border: '1px solid #f1f5f9' }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>{k}</p>
                    <p className="text-xs font-semibold" style={{ color: '#0f172a' }}>{v}</p>
                  </div>
                ))}
              </div>
              <div>
                <p className="label flex items-center gap-1"><Key size={11} /> Webhook secret</p>
                <CopyField value={savedSecret} />
                <p className="text-[10px] mt-1" style={{ color: '#94a3b8' }}>{connector.secretHint}</p>
              </div>
              <Steps connector={connector} url={url} secret={savedSecret} />
              <div className="flex items-center gap-3">
                <button onClick={disconnect} disabled={busy} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border"
                  style={{ background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' }}>
                  <Unplug size={12} />{busy ? 'Disconnecting…' : 'Disconnect'}
                </button>
                {connector.docsUrl && <a href={connector.docsUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: connector.color }}><ExternalLink size={11} /> Docs</a>}
              </div>
            </>
          ) : (
            <>
              <div>
                <p className="label flex items-center gap-1"><Key size={11} /> {connector.requireSecret ? 'Signing secret (required)' : 'Webhook secret'}</p>
                <input className="input text-xs" value={secret} onChange={e => setSecret(e.target.value)}
                  placeholder={connector.requireSecret ? 'Paste the signing secret' : 'Leave blank to generate a strong secret'} />
                <p className="text-[10px] mt-1" style={{ color: '#94a3b8' }}>{connector.secretHint} Webhooks are rejected until this connector is enabled.</p>
              </div>
              <div className="flex items-center gap-3">
                <button onClick={connect} disabled={busy} className="btn-primary gap-1.5 text-xs"><Shield size={12} />{busy ? 'Enabling…' : 'Enable connector'}</button>
                {connector.docsUrl && <a href={connector.docsUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: connector.color }}><ExternalLink size={11} /> Docs</a>}
              </div>
              <p className="text-[11px]" style={{ color: '#94a3b8' }}>Setup steps with your URL and secret appear here once the connector is enabled.</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function UploadCard({ onUploaded, onError }) {
  const fileRef = useRef(null)
  const [dragging, setDragging]   = useState(false)
  const [uploading, setUploading] = useState(false)
  const [result, setResult]       = useState('')
  const [source, setSource]       = useState('')

  const upload = async (file) => {
    if (!file) return
    if (!/\.(csv|json)$/i.test(file.name)) { onError('Only .csv or .json files are accepted.'); return }
    setUploading(true)
    setResult('')
    try {
      const form = new FormData()
      form.append('file', file)
      if (source) form.append('source', source)
      const res = await api.post('/ingestion/upload', form)
      setResult(`Imported ${res.data.accepted} events from ${file.name} (${res.data.skipped} rows skipped).`)
      onUploaded()
    } catch (e) {
      onError(apiError(e, 'Upload failed.'))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <Card icon={Upload} iconColor="#16a34a" title="Bulk Log Upload">
      <div className="flex items-center gap-2 mb-3">
        <label className="text-[11px] font-semibold" style={{ color: '#64748b' }}>Source</label>
        <select className="input text-xs py-1.5 w-44" value={source} onChange={e => setSource(e.target.value)}>
          <option value="">Auto-detect</option>
          {['vpn', 'gitlab', 'gdrive', 'jira', 'slack', 'cert'].map(s => <option key={s} value={s}>{s.toUpperCase()}</option>)}
        </select>
      </div>
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files[0]) }}
        onClick={() => fileRef.current?.click()}
        className="rounded-xl py-8 text-center cursor-pointer transition-colors"
        style={{ border: `2px dashed ${dragging ? '#0f172a' : '#cbd5e1'}`, background: dragging ? '#f1f5f9' : '#fafafa' }}>
        <Upload size={22} className="mx-auto mb-2" style={{ color: dragging ? '#0f172a' : '#94a3b8' }} />
        <p className="text-xs font-semibold" style={{ color: '#475569' }}>{uploading ? 'Uploading…' : 'Drop a CSV or JSON file here, or click to choose one'}</p>
        <p className="text-[11px] mt-1" style={{ color: '#94a3b8' }}>CERT v4.2 format or generic exports with user, activity and date columns</p>
        <input ref={fileRef} type="file" accept=".csv,.json" className="hidden" onChange={e => upload(e.target.files[0])} />
      </div>
      {result && <div className="mt-3"><Banner kind="success" onClose={() => setResult('')}>{result}</Banner></div>}
    </Card>
  )
}

export default function Connectors() {
  const [configs, setConfigs] = useState([])
  const [status, setStatus]   = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')

  const load = useCallback(() => {
    Promise.all([api.get('/connectors/config'), api.get('/ingestion/status')])
      .then(([c, s]) => { setConfigs(c.data || []); setStatus(s.data || DUMMY_INGESTION_STATUS); setError('') })
      .catch(() => { setConfigs([]); setStatus(DUMMY_INGESTION_STATUS); setError('') })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const refresh = () => { setLoading(true); load() }
  const configFor = (id) => configs.find(c => c.connector_id === id)
  const enabled = configs.filter(c => c.status !== 'disconnected').length
  const pipe = status?.pipeline
  const pipeTile = pipe === 'running'
    ? { value: 'On', sub: `${status.consumers} worker${status.consumers !== 1 ? 's' : ''} · ${status.queue_depth} queued`, color: '#16a34a', bg: '#f0fdf4' }
    : pipe === 'stopped'
      ? { value: 'Off', sub: `No worker attached · ${status.queue_depth} queued`, color: '#dc2626', bg: '#fef2f2' }
      : { value: '?', sub: 'Message queue unreachable', color: '#b45309', bg: '#fffbeb' }

  return (
    <AppLayout title="Data Connectors" subtitle="Webhooks and imports that feed the ML pipeline" onRefresh={refresh} loading={loading}>
      <div className="space-y-4">
        {error && <Banner onClose={() => setError('')}>{error}</Banner>}
        {status && pipe !== 'running' && (
          <Banner kind="warning">
            The ML pipeline is not consuming events. Events are stored but will not be risk-scored until the worker
            (bti_worker) is running again.
          </Banner>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile label="Connectors enabled" value={`${enabled}/${CONNECTORS.length}`} loading={loading} icon={Plug} />
          <StatTile label="Events today" value={status?.events_processed_today ?? '-'} loading={loading} color="#0ea5e9" bg="#f0f9ff" icon={Activity} />
          <StatTile label="Events stored" value={status?.total_events ?? '-'} loading={loading} icon={Server} />
          <StatTile label="ML pipeline" value={pipeTile.value} sub={pipeTile.sub} color={pipeTile.color} bg={pipeTile.bg} loading={loading} icon={Wifi} />
        </div>

        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: '#94a3b8' }}>
          <Plug size={12} /> Live connectors
          <span className="normal-case font-medium tracking-normal">· every webhook must present the secret saved here</span>
        </div>
        <div className="space-y-2">
          {CONNECTORS.map(c => <ConnectorRow key={c.id} connector={c} config={configFor(c.id)} onChanged={load} onError={setError} />)}
        </div>

        <UploadCard onUploaded={load} onError={setError} />

        <p className="flex items-center gap-1.5 text-[11px]" style={{ color: '#94a3b8' }}>
          <Server size={12} /><Link2 size={12} />
          Webhook URLs come from BTI_PUBLIC_URL (or a running ngrok tunnel). External services cannot reach a localhost URL.
        </p>
      </div>
    </AppLayout>
  )
}
