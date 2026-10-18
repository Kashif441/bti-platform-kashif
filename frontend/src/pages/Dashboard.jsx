import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldAlert, Siren, Activity, Clock, TrendingUp, ChevronRight, AlertTriangle, Target } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge } from '../components/ui/Badge'
import Skeleton from '../components/ui/Skeleton'
import api from '../api/client'
import { formatDate, scoreColor } from '../utils/format'

function StatCard({ icon: Icon, label, value, sub, color = '#3b82f6', loading }) {
  return (
    <div className="stat-card">
      <div className="flex items-start justify-between">
        <div className="p-2 rounded-lg" style={{ background: `${color}15`, border: `1px solid ${color}25` }}>
          <Icon size={16} style={{ color }} />
        </div>
      </div>
      {loading ? <Skeleton height={28} className="w-20 mt-2" /> : (
        <p className="text-2xl font-bold text-text-primary mt-2">{value ?? '—'}</p>
      )}
      <p className="text-xs text-text-secondary font-medium">{label}</p>
      {sub && <p className="text-xs text-text-muted">{sub}</p>}
    </div>
  )
}

export default function Dashboard() {
  const [data, setData] = useState({ stats: null, users: [], alerts: [], incidents: [] })
  const [feedback, setFeedback] = useState(null)
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  const fetchAll = () => {
    Promise.allSettled([
      api.get('/risk/scores/top'),
      api.get('/alerts'),
      api.get('/incidents'),
      api.get('/incidents/metrics'),
      api.get('/anomaly/feedback/report'),
    ]).then(([top, alerts, incidents, metrics, fb]) => {
      setData({
        users: top.value?.data || [],
        alerts: alerts.value?.data || [],
        incidents: incidents.value?.data || [],
        stats: metrics.value?.data || null,
      })
      setFeedback(fb.value?.data || null)
      setLoading(false)
    })
  }

  useEffect(() => {
    fetchAll()
    const t = setInterval(fetchAll, 10000)
    return () => clearInterval(t)
  }, [])

  const openIncidents = data.incidents.filter(i => i.status?.toUpperCase() === 'OPEN').length
  const criticalAlerts = data.alerts.filter(a => a.risk_band === 'CRITICAL' || a.risk_band === 'HIGH').length

  return (
    <AppLayout title="Security Operations Center" subtitle="Live threat monitoring dashboard" onRefresh={fetchAll} loading={loading}>
      {/* Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <StatCard icon={Activity}    label="Active Alerts"    value={data.alerts.length}   sub={`${criticalAlerts} critical/high`} color="#ef4444" loading={loading} />
        <StatCard icon={ShieldAlert} label="Open Incidents"   value={openIncidents}        sub="Require attention"                color="#f97316" loading={loading} />
        <StatCard icon={TrendingUp}  label="At-Risk Users"    value={data.users.length}    sub="Score ≥ 50"                       color="#8b5cf6" loading={loading} />
        <StatCard icon={Clock}       label="Mean Time Detect" value={data.stats?.avg_mttd_seconds >= 60 ? `${(data.stats.avg_mttd_seconds / 60).toFixed(1)}m` : data.stats?.avg_mttd_seconds >= 1 ? `${Math.round(data.stats.avg_mttd_seconds)}s` : 'N/A'} sub="Avg response time" color="#3b82f6" loading={loading} />
        <StatCard icon={Target}      label="Model Precision"
          value={feedback?.precision != null ? `${(feedback.precision * 100).toFixed(1)}%` : 'N/A'}
          sub={feedback?.total_feedback > 0 ? `${feedback.total_feedback} analyst verdicts` : 'No verdicts yet'}
          color="#22c55e" loading={loading} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Top At-Risk Users */}
        <div className="lg:col-span-2 card">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <AlertTriangle size={15} className="text-risk-high" /> Top At-Risk Users
            </h3>
            <span className="text-xs text-text-muted">{data.users.length} users</span>
          </div>
          <div className="divide-y divide-border/50">
            {loading ? Array.from({length:5}).map((_,i) => (
              <div key={i} className="px-5 py-3 flex items-center gap-3">
                <Skeleton height={32} className="w-8 rounded-full" />
                <div className="flex-1 space-y-1.5"><Skeleton height={13} className="w-32" /><Skeleton height={11} className="w-20" /></div>
                <Skeleton height={22} className="w-16" />
              </div>
            )) : data.users.length === 0 ? (
              <div className="px-5 py-8 text-center text-text-muted text-sm">No at-risk users detected</div>
            ) : data.users.slice(0, 8).map((u, i) => (
              <div
                key={i}
                onClick={() => navigate(`/users/${u.user_id}`)}
                className="flex items-center gap-3 px-5 py-3 hover:bg-bg-700/40 cursor-pointer transition-colors"
              >
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0" style={{ background: scoreColor(u.display_score) }}>
                  {u.user_id?.[0]?.toUpperCase() || 'U'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">{u.user_id}</p>
                  <p className="text-xs text-text-muted">{formatDate(u.computed_at)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-24 h-1.5 bg-bg-700 rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{ width: `${u.display_score || 0}%`, background: scoreColor(u.display_score) }} />
                  </div>
                  <span className="font-mono text-xs font-semibold w-6 text-right" style={{ color: scoreColor(u.display_score) }}>{u.display_score}</span>
                  <RiskBadge band={u.risk_band} />
                </div>
                <ChevronRight size={14} className="text-text-muted shrink-0" />
              </div>
            ))}
          </div>
        </div>

        {/* Recent Alerts */}
        <div className="card">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <Siren size={15} className="text-risk-critical" /> Recent Alerts
            </h3>
          </div>
          <div className="divide-y divide-border/50 max-h-80 overflow-y-auto">
            {loading ? Array.from({length:4}).map((_,i) => (
              <div key={i} className="px-4 py-3 space-y-1.5"><Skeleton height={13} className="w-full" /><Skeleton height={11} className="w-2/3" /></div>
            )) : data.alerts.length === 0 ? (
              <div className="px-4 py-8 text-center text-text-muted text-sm">No active alerts</div>
            ) : data.alerts.slice(0, 8).map((a, i) => (
              <div key={i} onClick={() => navigate('/alerts')} className="px-4 py-3 hover:bg-bg-700/40 cursor-pointer transition-colors">
                <div className="flex items-start justify-between gap-2 mb-0.5">
                  <p className="text-xs font-medium text-text-primary truncate">{a.user_id}</p>
                  <RiskBadge band={a.risk_band} />
                </div>
                <p className="text-xs text-text-muted line-clamp-1">{a.message || 'Anomaly detected'}</p>
                <p className="text-[10px] text-text-muted mt-1">{formatDate(a.created_at)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
