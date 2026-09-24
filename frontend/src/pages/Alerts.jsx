import { useState, useEffect } from 'react'
import { ChevronDown, ChevronUp, Check } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import { RiskBadge, StatusBadge } from '../components/ui/Badge'
import EmptyState from '../components/ui/EmptyState'
import { SkeletonCard } from '../components/ui/Skeleton'
import api from '../api/client'
import { formatDate } from '../utils/format'

function AlertCard({ alert, onAck }) {
  const [expanded, setExpanded] = useState(false)
  const [explain, setExplain] = useState(null)
  const [acking, setAcking] = useState(false)

  const loadExplain = () => {
    if (expanded) { setExpanded(false); return }
    if (!explain) {
      api.get(`/explain/user/${alert.user_id}`)
        .then(r => setExplain(r.data))
        .catch(() => setExplain({}))
    }
    setExpanded(true)
  }

  const ack = () => {
    setAcking(true)
    api.put(`/alerts/${alert.id}/acknowledge`)
      .then(() => onAck(alert.id))
      .catch(() => onAck(alert.id))
      .finally(() => setAcking(false))
  }

  return (
    <div className="card-hover overflow-hidden">
      <div className="flex items-start gap-4 p-4">
        <div className={`w-1 self-stretch rounded-full shrink-0 ${
          alert.risk_band === 'CRITICAL' ? 'bg-risk-critical' :
          alert.risk_band === 'HIGH' ? 'bg-risk-high' :
          alert.risk_band === 'MEDIUM' ? 'bg-risk-medium' : 'bg-risk-low'
        }`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <p className="font-semibold text-text-primary text-sm">{alert.user_id}</p>
            <RiskBadge band={alert.risk_band} />
            <StatusBadge status={alert.status} />
            <span className="text-xs text-text-muted ml-auto">{formatDate(alert.created_at)}</span>
          </div>
          <p className="text-sm text-text-secondary mt-1 line-clamp-2">
            {alert.trigger_rule
              ? alert.trigger_rule
              : alert.event_type
              ? alert.event_type
              : (alert.message || '').replace(/^\[BTI Alert\]\s*/i, '')}
          </p>
          {expanded && explain && (
            <div className="mt-3 p-3 rounded-lg bg-bg-900 border border-border text-xs space-y-2 animate-fade-in">
              <p className="text-text-secondary font-medium">Top Risk Drivers:</p>
              {(explain.top_features || []).slice(0,4).map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className={f.direction === 'increased_risk' ? 'text-risk-critical' : 'text-risk-low'}>
                    {f.direction === 'increased_risk' ? '↑' : '↓'}
                  </span>
                  <span className="text-text-secondary capitalize">{f.feature?.replace(/_/g,' ')}</span>
                  <span className="text-text-muted">SHAP: {f.shap_value?.toFixed(3)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={loadExplain} className="btn-ghost p-1.5 text-xs gap-1">
            {expanded ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
          </button>
          <button onClick={ack} disabled={acking} className="btn-secondary p-1.5">
            <Check size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Alerts() {
  const [alerts, setAlerts] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('ALL')

  const fetchAlerts = () => {
    api.get('/alerts')
      .then(r => setAlerts(r.data || []))
      .catch(() => setAlerts([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchAlerts()
    const t = setInterval(fetchAlerts, 15000)
    return () => clearInterval(t)
  }, [])

  const filtered = filter === 'ALL' ? alerts : alerts.filter(a => a.risk_band === filter)
  const counts = { ALL: alerts.length, CRITICAL: alerts.filter(a=>a.risk_band==='CRITICAL').length, HIGH: alerts.filter(a=>a.risk_band==='HIGH').length }

  return (
    <AppLayout title="Alert Inbox" subtitle="Real-time threat notifications" onRefresh={fetchAlerts} loading={loading}>
      <PageHeader
        title="Active Alerts"
        subtitle={`${alerts.length} alert${alerts.length !== 1 ? 's' : ''} requiring attention`}
        actions={
          <div className="flex flex-wrap gap-1.5 bg-bg-800 border border-border rounded-lg p-1">
            {['ALL','CRITICAL','HIGH','MEDIUM'].map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  filter === f ? 'bg-accent-blue text-white' : 'text-text-muted hover:text-text-primary'
                }`}>
                {f} {counts[f] !== undefined ? `(${counts[f]})` : ''}
              </button>
            ))}
          </div>
        }
      />
      {loading ? (
        <div className="space-y-3">{Array.from({length:4}).map((_,i) => <SkeletonCard key={i} />)}</div>
      ) : filtered.length === 0 ? (
        <EmptyState icon="🛡️" title="No alerts" message="No active alerts matching your filter." />
      ) : (
        <div className="space-y-3">
          {filtered.map(a => <AlertCard key={a.id} alert={a} onAck={id => setAlerts(v => v.filter(x => x.id !== id))} />)}
        </div>
      )}
    </AppLayout>
  )
}
