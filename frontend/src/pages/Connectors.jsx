import { useState, useEffect, useCallback } from 'react'
import {
  Wifi, WifiOff, Upload, RefreshCw, CheckCircle, AlertCircle,
  ChevronDown, ChevronUp, Plug, Link, Copy, ExternalLink,
  Shield, Unplug, Activity, Key,
} from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'

// ── Per-connector setup instructions ─────────────────────────────────────────
const CONNECTORS = [
  {
    id: 'gitlab',
    label: 'GitLab / Code Repository',
    description: 'Code commits, clones, push events, branch activity',
    color: '#e24329', bg: '#fff5f5', border: '#fecaca',
    secretHeader: 'X-Gitlab-Token',
    docsUrl: 'https://docs.gitlab.com/ee/user/project/integrations/webhooks.html',
    steps: (url, secret) => [
      { text: 'Open your GitLab project', detail: 'Settings → Webhooks' },
      { text: 'Paste the Webhook URL', detail: url, copy: true },
      { text: 'Set Secret Token', detail: secret, copy: true },
      { text: 'Select trigger events', detail: 'Push events, Merge request events, Tag push events' },
      { text: 'Click "Add webhook"', detail: null },
    ],
  },
  {
    id: 'slack',
    label: 'Slack',
    description: 'Messages, file shares, channel joins, DM activity',
    color: '#4a154b', bg: '#fdf4ff', border: '#e9d5ff',
    secretHeader: 'X-Slack-Signature',
    docsUrl: 'https://api.slack.com/apis/events-api',
    steps: (url, secret) => [
      { text: 'Go to api.slack.com/apps → Create New App', detail: 'Choose "From Scratch", name it BTI Monitor' },
      { text: 'Enable Event Subscriptions', detail: 'App Settings → Event Subscriptions → toggle On' },
      { text: 'Paste Request URL', detail: url, copy: true },
      { text: 'Subscribe to bot events', detail: 'message.channels, file_shared, member_joined_channel' },
      { text: 'Copy Signing Secret into BTI secret field', detail: 'Basic Information → App Credentials → Signing Secret', copy: false },
      { text: 'Install app to workspace', detail: 'OAuth & Permissions → Install to Workspace' },
    ],
    secretLabel: 'Signing Secret (from Slack App → Basic Information)',
  },
  {
    id: 'jira',
    label: 'Jira',
    description: 'Ticket updates, project access, issue activity',
    color: '#0052cc', bg: '#eff6ff', border: '#bfdbfe',
    secretHeader: null,
    docsUrl: 'https://developer.atlassian.com/server/jira/platform/webhooks/',
    steps: (url, _secret) => [
      { text: 'Open Jira as Admin', detail: 'Settings → System → WebHooks (in Advanced section)' },
      { text: 'Click "Create a WebHook"', detail: null },
      { text: 'Paste URL', detail: url, copy: true },
      { text: 'Select events', detail: 'Issue: created, updated, deleted | Comment: created' },
      { text: 'Click "Create"', detail: null },
    ],
  },
  {
    id: 'gdrive',
    label: 'Google Drive',
    description: 'File downloads, uploads, shares, folder access',
    color: '#0f9d58', bg: '#f0fdf4', border: '#bbf7d0',
    secretHeader: 'X-Goog-Channel-Token',
    docsUrl: 'https://developers.google.com/drive/api/guides/push',
    steps: (url, secret) => [
      { text: 'Open Google Cloud Console', detail: 'console.cloud.google.com → Enable Drive API' },
      { text: 'Create a push notification channel', detail: 'Use Drive API files.watch() or the Explorer' },
      { text: 'Set address to BTI URL', detail: url, copy: true },
      { text: 'Set token (optional)', detail: secret, copy: true },
      { text: 'Grant service account access', detail: 'Share your Drive folder with the service account email' },
    ],
  },
  {
    id: 'vpn',
    label: 'VPN / Active Directory',
    description: 'Authentication logs, remote access, login anomalies',
    color: '#4f46e5', bg: '#eef2ff', border: '#c7d2fe',
    secretHeader: 'X-Webhook-Secret',
    docsUrl: null,
    showProviders: true,
    steps: (url, secret) => [
      { text: 'Choose your VPN provider below', detail: null },
      { text: 'Paste the Webhook URL into your VPN dashboard', detail: url, copy: true },
      { text: 'Add the secret as a header', detail: `X-Webhook-Secret: ${secret}`, copy: true },
      { text: 'Select connect/disconnect events', detail: 'vpn.session.start and vpn.session.end (or equivalent)' },
      { text: 'Save and trigger a test event', detail: null },
    ],
  },
]

const VPN_PROVIDERS = [
  { id: 'tailscale',   name: 'Tailscale',            color: '#5352ED', suffix: '?provider=tailscale',   docsUrl: 'https://tailscale.com/kb/1213/webhooks' },
  { id: 'cloudflare',  name: 'Cloudflare Zero Trust', color: '#F6821F', suffix: '?provider=cloudflare',  docsUrl: 'https://developers.cloudflare.com/logs/get-started/enable-destinations/http/' },
  { id: 'perimeter81', name: 'Perimeter81',           color: '#00B4D8', suffix: '?provider=perimeter81', docsUrl: 'https://support.perimeter81.com/docs/webhooks' },
  { id: 'nordlayer',   name: 'NordLayer',             color: '#4687FF', suffix: '?provider=nordlayer',   docsUrl: 'https://nordlayer.com/blog/nordlayer-api/' },
  { id: 'generic',     name: 'Other / Custom',        color: '#6b7280', suffix: '?provider=generic',     docsUrl: null },
]

// ── Helpers ───────────────────────────────────────────────────────────────────
function timeAgo(iso) {
  if (!iso) return 'Never'
  const s = (Date.now() - new Date(iso)) / 1000
  if (s < 60)    return `${Math.round(s)}s ago`
  if (s < 3600)  return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

function CopyButton({ text, small }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button onClick={copy} title="Copy" style={{ background: 'none', border: 'none', cursor: 'pointer', color: copied ? '#16a34a' : '#aaa', padding: '0 2px', flexShrink: 0 }}>
      {copied ? <CheckCircle size={small ? 12 : 14} /> : <Copy size={small ? 12 : 14} />}
    </button>
  )
}

function StatusChip({ status }) {
  const map = {
    connected:    { label: 'Connected',    bg: '#f0fdf4', border: '#bbf7d0', color: '#16a34a' },
    configured:   { label: 'Configured',   bg: '#fffbeb', border: '#fde68a', color: '#d97706' },
    disconnected: { label: 'Not Connected', bg: '#f9fafb', border: '#e5e7eb', color: '#6b7280' },
    error:        { label: 'Error',        bg: '#fef2f2', border: '#fecaca', color: '#dc2626' },
  }
  const { label, bg, border, color } = map[status] || map.disconnected
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color, background: bg, border: `1px solid ${border}`, borderRadius: 99, padding: '3px 10px' }}>
      {label}
    </span>
  )
}

// ── Setup Panel (disconnected state) ─────────────────────────────────────────
function SetupPanel({ connector, onSaved, webhookUrlFromServer }) {
  const [secret, setSecret] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const webhookUrl = webhookUrlFromServer || `http://localhost:8000/api/v1/connectors/${connector.id}`
  const previewSecret = secret || '(auto-generated on save)'
  const steps = connector.steps(webhookUrl, secret || '<your-secret>')

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const res = await api.post(`/connectors/${connector.id}/connect`, { webhook_secret: secret || '' })
      onSaved(res.data)
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ padding: '16px 18px', background: '#fafafa', borderTop: '1px solid #f0f0f0' }}>

      {/* Webhook URL */}
      <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', marginBottom: 8 }}>
        BTI Webhook URL
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1.5px solid #e0e7ff', borderRadius: 10, padding: '9px 12px', marginBottom: 14 }}>
        <Link size={13} style={{ color: connector.color, flexShrink: 0 }} />
        <code style={{ flex: 1, fontSize: 11, color: '#1e1b4b', wordBreak: 'break-all' }}>{webhookUrl}</code>
        <CopyButton text={webhookUrl} />
      </div>

      {/* Secret field */}
      <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', marginBottom: 6 }}>
        {connector.secretLabel || (connector.secretHeader ? `Webhook Secret (sent as ${connector.secretHeader})` : 'Webhook Secret')}
      </p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 18, alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Key size={12} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#aaa' }} />
          <input
            type="text"
            placeholder="Leave blank to auto-generate"
            value={secret}
            onChange={e => setSecret(e.target.value)}
            style={{ width: '100%', border: '1.5px solid #ebebeb', borderRadius: 8, padding: '8px 10px 8px 30px', fontSize: 12, outline: 'none', boxSizing: 'border-box' }}
            onFocus={e => e.target.style.borderColor = connector.color}
            onBlur={e => e.target.style.borderColor = '#ebebeb'}
          />
        </div>
      </div>

      {/* Step-by-step instructions */}
      <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', marginBottom: 10 }}>
        Setup Steps for {connector.label}
      </p>

      {/* VPN provider selector */}
      {connector.showProviders && <VpnProviderTabs webhookUrl={webhookUrl} secret={secret || '<your-secret>'} />}

      {!connector.showProviders && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
          {steps.map((step, i) => (
            <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: '#fff', border: '1px solid #f0f0f0', borderRadius: 10, padding: '10px 14px' }}>
              <span style={{ width: 22, height: 22, borderRadius: '50%', background: connector.color, color: '#fff', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#111', marginBottom: step.detail ? 4 : 0 }}>{step.text}</p>
                {step.detail && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <code style={{ flex: 1, fontSize: 11, color: '#555', background: '#f5f5f5', padding: '2px 8px', borderRadius: 6, wordBreak: 'break-all' }}>{step.detail}</code>
                    {step.copy && <CopyButton text={step.detail} small />}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#dc2626', marginBottom: 12, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '8px 12px' }}>
          <AlertCircle size={13} />{error}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button onClick={save} disabled={saving} style={{
          display: 'flex', alignItems: 'center', gap: 7,
          background: saving ? '#e0e7ff' : connector.color,
          color: saving ? '#a5b4fc' : '#fff',
          border: 'none', borderRadius: 9, padding: '9px 20px',
          fontSize: 12, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer',
        }}>
          {saving
            ? <span style={{ width: 12, height: 12, border: '2px solid #a5b4fc', borderTopColor: connector.color, borderRadius: '50%', display: 'inline-block', animation: 'spin 0.7s linear infinite' }} />
            : <Shield size={12} />
          }
          {saving ? 'Saving…' : 'Save & Activate'}
        </button>
        {connector.docsUrl && (
          <a href={connector.docsUrl} target="_blank" rel="noreferrer"
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: connector.color, fontWeight: 600, textDecoration: 'none' }}>
            <ExternalLink size={11} /> Docs
          </a>
        )}
      </div>
    </div>
  )
}

// ── VPN provider step tabs ────────────────────────────────────────────────────
function VpnProviderTabs({ webhookUrl, secret }) {
  const [provider, setProvider] = useState(VPN_PROVIDERS[0])

  const steps = {
    tailscale: [
      { text: 'Open Tailscale Admin Console', detail: 'admin.tailscale.com → Settings → Webhooks' },
      { text: 'Click "Add endpoint"', detail: null },
      { text: 'Paste Webhook URL', detail: `${webhookUrl}?provider=tailscale`, copy: true },
      { text: 'Select events', detail: 'user.login.success, user.login.failure, nodeConnected, nodeDisconnected' },
      { text: 'Save and click "Test"', detail: null },
    ],
    cloudflare: [
      { text: 'Open Cloudflare Zero Trust Dashboard', detail: 'dash.cloudflare.com → Zero Trust → Logs → Logpush' },
      { text: 'Create new Logpush job → Dataset: Gateway Network Activity', detail: null },
      { text: 'Set destination: HTTP', detail: `${webhookUrl}?provider=cloudflare`, copy: true },
      { text: 'Add header', detail: 'Content-Type: application/json' },
      { text: 'Save and start the job', detail: null },
    ],
    perimeter81: [
      { text: 'Open Perimeter81 Management Console', detail: 'app.perimeter81.com → Settings → Webhooks' },
      { text: 'Click "New Webhook"', detail: null },
      { text: 'Paste URL', detail: `${webhookUrl}?provider=perimeter81`, copy: true },
      { text: 'Select events', detail: 'vpn.session.start and vpn.session.end' },
      { text: 'Enable and Save', detail: null },
    ],
    nordlayer: [
      { text: 'Open NordLayer Control Panel', detail: 'my.nordlayer.com → Organization → Activity Webhooks' },
      { text: 'Add a new webhook endpoint', detail: null },
      { text: 'Paste URL', detail: `${webhookUrl}?provider=nordlayer`, copy: true },
      { text: 'Select USER_CONNECTED and USER_DISCONNECTED', detail: null },
      { text: 'Save', detail: null },
    ],
    generic: [
      { text: 'Configure your VPN tool to POST on connect/disconnect', detail: `${webhookUrl}?provider=generic`, copy: true },
      { text: 'Add secret header', detail: `X-Webhook-Secret: ${secret}`, copy: true },
      { text: 'Payload format', detail: '{"user_id":"john","action":"connect","client_ip":"1.2.3.4","gateway":"MyVPN"}' },
    ],
  }

  const activeSteps = steps[provider.id] || []

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {VPN_PROVIDERS.map(p => (
          <button key={p.id} onClick={() => setProvider(p)} style={{
            padding: '5px 12px', borderRadius: 99, fontSize: 11, fontWeight: 700, cursor: 'pointer',
            border: `2px solid ${provider.id === p.id ? p.color : '#e5e7eb'}`,
            background: provider.id === p.id ? p.color : '#fff',
            color: provider.id === p.id ? '#fff' : '#555',
            transition: 'all .15s',
          }}>{p.name}</button>
        ))}
        {provider.docsUrl && (
          <a href={provider.docsUrl} target="_blank" rel="noreferrer"
            style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: provider.color, fontWeight: 600, textDecoration: 'none', marginLeft: 'auto', alignSelf: 'center' }}>
            <ExternalLink size={11} /> {provider.name} Docs
          </a>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {activeSteps.map((step, i) => (
          <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: '#fff', border: '1px solid #f0f0f0', borderRadius: 10, padding: '10px 14px' }}>
            <span style={{ width: 22, height: 22, borderRadius: '50%', background: provider.color, color: '#fff', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 12, fontWeight: 600, color: '#111', marginBottom: step.detail ? 4 : 0 }}>{step.text}</p>
              {step.detail && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <code style={{ flex: 1, fontSize: 11, color: '#555', background: '#f5f5f5', padding: '2px 8px', borderRadius: 6, wordBreak: 'break-all' }}>{step.detail}</code>
                  {step.copy && <CopyButton text={step.detail} small />}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Active Panel (configured / connected state) ───────────────────────────────
function ActivePanel({ connector, config, onDisconnect, disconnecting }) {
  const [copied, setCopied] = useState(null)
  const [vpnProvider, setVpnProvider] = useState(VPN_PROVIDERS[0])

  const copy = (text, key) => {
    navigator.clipboard.writeText(text).catch(() => {})
    setCopied(key)
    setTimeout(() => setCopied(null), 2000)
  }

  const webhookUrl = config.webhook_url || ''
  const secret = config.webhook_secret || ''
  const displayUrl = connector.showProviders ? `${webhookUrl}?provider=${vpnProvider.id}` : webhookUrl

  return (
    <div style={{ padding: '16px 18px', background: '#fafafa', borderTop: '1px solid #f0f0f0' }}>

      {/* Stats */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 14px', flex: 1, minWidth: 110 }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>Last Event</p>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#111' }}>{timeAgo(config.last_event_at)}</p>
        </div>
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 14px', flex: 1, minWidth: 110 }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>Events Today</p>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#111' }}>{config.events_today ?? 0}</p>
        </div>
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 10, padding: '10px 14px', flex: 2, minWidth: 180 }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>Connected Since</p>
          <p style={{ fontSize: 12, fontWeight: 600, color: '#555' }}>{config.connected_at ? new Date(config.connected_at).toLocaleDateString() : '—'}</p>
        </div>
      </div>

      {/* VPN provider tabs */}
      {connector.showProviders && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          {VPN_PROVIDERS.map(p => (
            <button key={p.id} onClick={() => setVpnProvider(p)} style={{
              padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 700, cursor: 'pointer',
              border: `2px solid ${vpnProvider.id === p.id ? p.color : '#e5e7eb'}`,
              background: vpnProvider.id === p.id ? p.color : '#fff',
              color: vpnProvider.id === p.id ? '#fff' : '#555',
            }}>{p.name}</button>
          ))}
        </div>
      )}

      {/* Webhook URL */}
      <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', marginBottom: 6 }}>Webhook URL</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1.5px solid #e0e7ff', borderRadius: 10, padding: '9px 12px', marginBottom: 10 }}>
        <Link size={13} style={{ color: connector.color, flexShrink: 0 }} />
        <code style={{ flex: 1, fontSize: 11, color: '#1e1b4b', wordBreak: 'break-all' }}>{displayUrl}</code>
        <button onClick={() => copy(displayUrl, 'url')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: copied === 'url' ? '#16a34a' : connector.color, flexShrink: 0 }}>
          {copied === 'url' ? <CheckCircle size={14} /> : <Copy size={14} />}
        </button>
      </div>

      {/* Secret */}
      {secret && (
        <>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', marginBottom: 6 }}>
            {connector.secretHeader ? `Secret Header: ${connector.secretHeader}` : 'Webhook Secret'}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1.5px solid #fde68a', borderRadius: 10, padding: '9px 12px', marginBottom: 14 }}>
            <Key size={13} style={{ color: '#d97706', flexShrink: 0 }} />
            <code style={{ flex: 1, fontSize: 11, color: '#92400e', wordBreak: 'break-all' }}>{secret}</code>
            <button onClick={() => copy(secret, 'secret')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: copied === 'secret' ? '#16a34a' : '#d97706', flexShrink: 0 }}>
              {copied === 'secret' ? <CheckCircle size={14} /> : <Copy size={14} />}
            </button>
          </div>
        </>
      )}

      {/* Actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button onClick={onDisconnect} disabled={disconnecting} style={{
          display: 'flex', alignItems: 'center', gap: 7,
          background: '#fef2f2', color: '#dc2626',
          border: '1px solid #fecaca', borderRadius: 9, padding: '8px 16px',
          fontSize: 12, fontWeight: 700, cursor: disconnecting ? 'not-allowed' : 'pointer',
        }}>
          <Unplug size={12} />{disconnecting ? 'Disconnecting…' : 'Disconnect'}
        </button>
        {connector.docsUrl && (
          <a href={connector.docsUrl} target="_blank" rel="noreferrer"
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: connector.color, fontWeight: 600, textDecoration: 'none' }}>
            <ExternalLink size={11} /> Docs
          </a>
        )}
      </div>
    </div>
  )
}

// ── Connector Card ────────────────────────────────────────────────────────────
function ConnectorCard({ connector, config, onRefresh }) {
  const [expanded, setExpanded] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  const status = config?.status || 'disconnected'
  const isActive = status === 'connected' || status === 'configured'

  const handleSaved = () => onRefresh()

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      await api.delete(`/connectors/${connector.id}`)
      onRefresh()
    } finally {
      setDisconnecting(false)
    }
  }

  return (
    <div style={{ border: `1px solid ${expanded ? connector.border : '#ebebeb'}`, borderRadius: 14, background: '#fff', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.04)', transition: 'border-color .15s' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '16px 18px', cursor: 'pointer' }} onClick={() => setExpanded(e => !e)}>
        <div style={{ width: 38, height: 38, borderRadius: 10, flexShrink: 0, background: connector.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {isActive ? <Wifi size={16} style={{ color: connector.color }} /> : <WifiOff size={16} style={{ color: '#d1d5db' }} />}
        </div>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#111', marginBottom: 2 }}>{connector.label}</p>
          <p style={{ fontSize: 11, color: '#888' }}>{connector.description}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isActive && config?.events_today > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, color: connector.color, background: connector.bg, border: `1px solid ${connector.border}`, borderRadius: 99, padding: '2px 9px', display: 'flex', alignItems: 'center', gap: 4 }}>
              <Activity size={9} />{config.events_today} today
            </span>
          )}
          <StatusChip status={status} />
          {expanded ? <ChevronUp size={14} style={{ color: '#aaa' }} /> : <ChevronDown size={14} style={{ color: '#aaa' }} />}
        </div>
      </div>

      {expanded && (
        isActive
          ? <ActivePanel connector={connector} config={config} onDisconnect={handleDisconnect} disconnecting={disconnecting} />
          : <SetupPanel connector={connector} onSaved={handleSaved} webhookUrlFromServer={config?.webhook_url} />
      )}
    </div>
  )
}

// ── File Upload Card ──────────────────────────────────────────────────────────
function FileUploadCard({ onUpload }) {
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)
  const [source, setSource] = useState('')
  const fileRef = { current: null }

  const doUpload = async (file) => {
    if (!file) return
    if (!file.name.endsWith('.csv') && !file.name.endsWith('.json')) { setResult({ ok: false, msg: 'Only .csv or .json files accepted.' }); return }
    setUploading(true); setResult(null)
    try {
      const form = new FormData()
      form.append('file', file)
      if (source) form.append('source', source)
      const res = await api.post('/ingestion/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } })
      setResult({ ok: true, msg: `Imported ${res.data.accepted} events (${res.data.skipped} skipped)` })
      onUpload?.()
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || 'Upload failed.' })
    } finally { setUploading(false) }
  }

  return (
    <div style={{ border: '1px solid #ebebeb', borderRadius: 14, background: '#fff', padding: '18px', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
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
        <label style={{ fontSize: 10, fontWeight: 700, color: '#888', textTransform: 'uppercase', display: 'block', marginBottom: 4 }}>Source Tag (optional)</label>
        <select value={source} onChange={e => setSource(e.target.value)} style={{ border: '1.5px solid #ebebeb', borderRadius: 8, padding: '7px 10px', fontSize: 12, background: '#fff', outline: 'none', width: 200 }}>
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
        onDrop={e => { e.preventDefault(); setDragging(false); doUpload(e.dataTransfer.files[0]) }}
        onClick={() => fileRef.current?.click()}
        style={{ border: `2px dashed ${dragging ? '#4f46e5' : '#e0e7ff'}`, borderRadius: 12, padding: '32px 20px', textAlign: 'center', background: dragging ? '#eef2ff' : '#fafafe', cursor: 'pointer', transition: 'all .15s' }}
      >
        <Upload size={24} style={{ color: dragging ? '#4f46e5' : '#c7d2fe', margin: '0 auto 10px' }} />
        <p style={{ fontSize: 13, fontWeight: 600, color: dragging ? '#4f46e5' : '#888' }}>{uploading ? 'Uploading…' : 'Drop CSV / JSON here or click to browse'}</p>
        <p style={{ fontSize: 11, color: '#bbb', marginTop: 4 }}>Supports CERT v4.2 format and generic log exports</p>
        <input ref={fileRef} type="file" accept=".csv,.json" style={{ display: 'none' }} onChange={e => doUpload(e.target.files[0])} />
      </div>
      {result && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12, fontWeight: 600, color: result.ok ? '#16a34a' : '#dc2626' }}>
          {result.ok ? <CheckCircle size={13} /> : <AlertCircle size={13} />}{result.msg}
        </div>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function Connectors() {
  const [configs, setConfigs] = useState([])
  const [status, setStatus]   = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const fetchAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [cfgRes, statRes] = await Promise.all([
        api.get('/connectors/config'),
        api.get('/ingestion/status'),
      ])
      setConfigs(cfgRes.data)
      setStatus(statRes.data)
    } catch { /* keep stale */ }
    finally { setRefreshing(false) }
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  const getConfig = (id) => configs.find(c => c.connector_id === id) || null
  const onlineCount = configs.filter(c => c.status === 'connected' || c.status === 'configured').length

  return (
    <AppLayout title="Data Connectors" subtitle="Configure webhooks to stream live events into the pipeline">
      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12, marginBottom: 20 }}>
        {[
          { label: 'Connectors Active', value: `${onlineCount} / ${CONNECTORS.length}`, color: '#16a34a' },
          { label: 'Events Today',      value: status?.events_processed_today ?? '—',    color: '#4f46e5' },
          { label: 'Total Events',      value: status?.total_events ?? '—',               color: '#0891b2' },
          { label: 'Pipeline',          value: status?.pipeline === 'running' ? 'Running' : 'Stopped', color: status?.pipeline === 'running' ? '#16a34a' : '#dc2626' },
        ].map(s => (
          <div key={s.label} style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 12, padding: '14px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
            <p style={{ fontSize: 10, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', marginBottom: 4 }}>{s.label}</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: s.color }}>{s.value}</p>
          </div>
        ))}
        <div onClick={fetchAll} style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 12, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 3px rgba(0,0,0,.04)', cursor: 'pointer' }}>
          <div style={{ textAlign: 'center' }}>
            <RefreshCw size={18} style={{ color: refreshing ? '#4f46e5' : '#aaa', margin: '0 auto 6px', animation: refreshing ? 'spin 0.7s linear infinite' : 'none' }} />
            <p style={{ fontSize: 11, fontWeight: 600, color: '#888' }}>Refresh</p>
          </div>
        </div>
      </div>

      {/* Cards */}
      <div style={{ marginBottom: 16 }}>
        <p style={{ fontSize: 11, fontWeight: 700, color: '#aaa', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>
          <Plug size={11} style={{ display: 'inline', marginRight: 6 }} />
          Live Connectors - click to set up or manage
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {CONNECTORS.map(c => <ConnectorCard key={c.id} connector={c} config={getConfig(c.id)} onRefresh={fetchAll} />)}
        </div>
      </div>

      <FileUploadCard onUpload={fetchAll} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </AppLayout>
  )
}
