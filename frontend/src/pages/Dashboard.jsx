import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Shield, Siren, Activity, Clock, TrendingUp, ChevronRight,
  AlertTriangle, Target, Users, Brain, Lightbulb, Gauge,
  CheckCircle2, AlertCircle,
} from 'lucide-react'
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import AppLayout from '../components/layout/AppLayout'
import { Card } from '../components/ui/Surface'
import { RiskBadge } from '../components/ui/Badge'
import Skeleton from '../components/ui/Skeleton'
import api from '../api/client'
import { formatDate, scoreColor, riskBandClass } from '../utils/format'

const BAND_COLORS = {
  CRITICAL: '#dc2626',
  HIGH:     '#ea580c',
  MEDIUM:   '#ca8a04',
  LOW:      '#16a34a',
}

const BAND_BG = {
  CRITICAL: '#fef2f2',
  HIGH:     '#fff7ed',
  MEDIUM:   '#fefce8',
  LOW:      '#f0fdf4',
}

const BUBBLE_POSITIONS = [
  { top: '8%',    left: '19%'  },
  { top: '8%',    right: '17%' },
  { top: '36%',   left: '5%'   },
  { bottom: '10%', left: '21%' },
  { bottom: '16%', right: '19%' },
]

function MetricBubble({ value, label, icon: Icon, color, size = 88, style, loading }) {
  return (
    <div
      className="absolute flex flex-col items-center justify-center rounded-full text-center cursor-default select-none animate-float"
      style={{
        width: size, height: size,
        background: 'rgba(255,255,255,0.88)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        boxShadow: '0 8px 32px rgba(100,100,160,0.18), 0 2px 8px rgba(100,100,160,0.10), inset 0 1px 0 rgba(255,255,255,1)',
        border: '1.5px solid rgba(255,255,255,0.96)',
        ...style,
      }}
    >
      {Icon && (
        <div className="w-6 h-6 rounded-lg flex items-center justify-center mb-1"
          style={{ background: `${color}15`, border: `1px solid ${color}20` }}>
          <Icon size={12} style={{ color }} />
        </div>
      )}
      {loading ? (
        <div className="w-8 h-3 rounded shimmer mt-1" />
      ) : (
        <p className="font-black leading-none font-mono"
          style={{ color, fontSize: size >= 105 ? 22 : size >= 88 ? 19 : 16 }}>
          {value ?? '—'}
        </p>
      )}
      <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 mt-0.5 leading-tight px-2 text-center">{label}</p>
    </div>
  )
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white rounded-lg py-1.5 px-2.5 text-[11px]" style={{ boxShadow: '0 4px 16px rgba(15,23,42,0.12)' }}>
      <p className="text-text-muted">{label}</p>
      <p className="font-bold text-risk-high">{payload[0].value} alerts</p>
    </div>
  )
}

export default function Dashboard() {
  const [data, setData]       = useState({ stats: null, users: [], alerts: [], incidents: [] })
  const [feedback, setFeedback] = useState(null)
  const [loading, setLoading] = useState(true)
  const [connStatus, setConnStatus] = useState('connecting') // 'connecting' | 'live' | 'offline'
  const navigate = useNavigate()

  const fetchAll = () => {
    Promise.allSettled([
      api.get('/risk/scores/top'),
      api.get('/alerts'),
      api.get('/incidents'),
      api.get('/incidents/metrics'),
      api.get('/anomaly/feedback/report'),
    ]).then(([top, alerts, incidents, metrics, fb]) => {
      const anySuccess = [top, alerts, incidents, metrics, fb].some(r => r.status === 'fulfilled')
      const allFailed  = [top, alerts, incidents, metrics, fb].every(r => r.status === 'rejected')
      setConnStatus(allFailed ? 'offline' : anySuccess ? 'live' : 'offline')
      setData({
        users:     top.value?.data || [],
        alerts:    alerts.value?.data || [],
        incidents: incidents.value?.data || [],
        stats:     metrics.value?.data || null,
      })
      setFeedback(fb.value?.data || null)
      setLoading(false)
    })
  }

  useEffect(() => { fetchAll(); const t = setInterval(fetchAll, 10000); return () => clearInterval(t) }, [])

  const openIncidents  = data.incidents.filter(i => i.status?.toUpperCase() === 'OPEN').length
  const criticalAlerts = data.alerts.filter(a => a.risk_band === 'CRITICAL').length
  const highAlerts     = data.alerts.filter(a => a.risk_band === 'HIGH').length
  const critAndHigh    = criticalAlerts + highAlerts
  const mttdLabel = data.stats?.avg_mttd_seconds >= 60
    ? `${(data.stats.avg_mttd_seconds / 60).toFixed(1)}m`
    : data.stats?.avg_mttd_seconds >= 1 ? `${Math.round(data.stats.avg_mttd_seconds)}s` : 'N/A'
  const precisionLabel = feedback?.precision != null
    ? `${(feedback.precision * 100).toFixed(0)}%` : 'N/A'

  const alertTrend = useMemo(() => {
    // Index alerts by day timestamp (midnight)
    const byDay = {}
    data.alerts.forEach(a => {
      if (!a.created_at) return
      const d = new Date(a.created_at)
      const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
      byDay[ts] = (byDay[ts] || 0) + 1
    })
    // Always show the last 30 calendar days anchored to today, zero-filling gaps
    const today = new Date()
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (29 - i))
      return {
        date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        count: byDay[d.getTime()] || 0,
      }
    })
  }, [data.alerts])

  const riskDistribution = useMemo(() => {
    const counts = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 }
    data.users.forEach(u => { if (counts[u.risk_band] !== undefined) counts[u.risk_band]++ })
    const total = data.users.length || 1
    return [
      { key: 'LOW',      color: '#16a34a', pct: Math.round(counts.LOW / total * 100) },
      { key: 'MED',      color: '#ca8a04', pct: Math.round(counts.MEDIUM / total * 100) },
      { key: 'HIGH',     color: '#ea580c', pct: Math.round(counts.HIGH / total * 100) },
      { key: 'CRIT',     color: '#dc2626', pct: Math.round(counts.CRITICAL / total * 100) },
    ]
  }, [data.users])

  const insightText = criticalAlerts > 0
    ? `${criticalAlerts} CRITICAL alert${criticalAlerts !== 1 ? 's' : ''}${highAlerts > 0 ? ` and ${highAlerts} HIGH` : ''} require immediate attention.`
    : highAlerts > 0
    ? `${highAlerts} HIGH-risk alert${highAlerts !== 1 ? 's' : ''} require analyst attention.`
    : openIncidents > 0
    ? `${openIncidents} open incident ${openIncidents === 1 ? 'case' : 'cases'} pending SOC response.`
    : 'All systems within normal behavioral parameters.'

  const bubbles = [
    { value: data.alerts.length, label: 'Alerts',    icon: Siren,        color: '#dc2626', size: 90  },
    { value: openIncidents,      label: 'Incidents',  icon: AlertCircle,  color: '#ea580c', size: 84  },
    { value: data.users.length,  label: 'At-Risk',    icon: Users,        color: '#0f172a', size: 108 },
    { value: mttdLabel,          label: 'Avg MTTD',   icon: Clock,        color: '#0891b2', size: 84  },
    { value: precisionLabel,     label: 'Fidelity',   icon: Brain,        color: '#16a34a', size: 80  },
  ]

  return (
    <AppLayout title="Security Operations Center" subtitle="Live threat monitoring" onRefresh={fetchAll} loading={loading}>

      {/* ── Hero orbital ── */}
      <div
        className="relative w-full mb-6 rounded-2xl overflow-hidden select-none h-[260px] sm:h-[360px] lg:h-[430px]"
        style={{
          background: 'linear-gradient(145deg, #f1f5f9 0%, #e8edf5 45%, #e2e8f0 100%)',
          boxShadow: '0 4px 20px rgba(15,23,42,0.07), 0 1px 4px rgba(15,23,42,0.04)',
          border: '1px solid #e2e8f0',
        }}
      >
        {/* Dot texture */}
        <div className="absolute inset-0 pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(rgba(15,23,42,0.08) 1px, transparent 1px)', backgroundSize: '28px 28px' }} />

        {/* Radial glow */}
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
          <div style={{ width: 380, height: 380, background: 'radial-gradient(circle, rgba(15,23,42,0.05) 0%, transparent 70%)', borderRadius: '50%' }} />
        </div>

        {/* Static concentric rings */}
        <div className="absolute inset-0 pointer-events-none">
          {[78, 128, 178, 230].map((r, i) => (
            <div key={r} className="absolute rounded-full" style={{
              width: r * 2, height: r * 2,
              border: `${i === 0 ? 2 : 1.5}px solid rgba(15,23,42,${0.18 - i * 0.03})`,
              top: '50%', left: '50%',
              transform: 'translate(-50%,-50%)',
            }} />
          ))}
          {/* Slow-spin dashed outer ring */}
          <div className="animate-spin-slow absolute rounded-full" style={{
            width: 270 * 2, height: 270 * 2,
            border: '1.5px dashed rgba(15,23,42,0.12)',
            top: '50%', left: '50%',
            transform: 'translate(-50%,-50%)',
          }} />
          {/* Expanding pulse rings */}
          <div className="animate-pulse-ring absolute rounded-full" style={{
            width: 140 * 2, height: 140 * 2,
            border: '2.5px solid rgba(15,23,42,0.15)',
            top: '50%', left: '50%',
          }} />
          <div className="animate-pulse-ring-2 absolute rounded-full" style={{
            width: 140 * 2, height: 140 * 2,
            border: '2.5px solid rgba(15,23,42,0.10)',
            top: '50%', left: '50%',
          }} />
        </div>

        {/* Top label */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 z-20 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-pulse shrink-0" />
          <span className="text-[11px] font-semibold text-slate-500 tracking-wide">
            <span className="hidden sm:inline">Continuous Behavioral Monitoring</span>
            <span className="sm:hidden">BTI Monitor</span>
            {!loading && data.users.length > 0 && <span className="hidden sm:inline"> · {data.users.length} Users Tracked</span>}
          </span>
        </div>

        {/* Center BTI shield */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center">
          <div
            className="w-[80px] h-[80px] rounded-full flex items-center justify-center"
            style={{
              background: 'white',
              boxShadow: '0 0 0 10px rgba(15,23,42,0.07), 0 0 0 22px rgba(15,23,42,0.03), 0 16px 48px rgba(15,23,42,0.15)',
            }}
          >
            <div className="w-[50px] h-[50px] rounded-2xl flex flex-col items-center justify-center"
              style={{ background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', boxShadow: '0 4px 16px rgba(15,23,42,0.35)' }}>
              <Shield size={22} className="text-white mb-0.5" />
              <span className="text-[6px] font-black text-slate-200 tracking-[0.18em]">BTI</span>
            </div>
          </div>
          <p className="text-[9px] text-slate-400 mt-2.5 font-medium">
            {loading ? 'Initializing...' : 'Last scan: now'}
          </p>
        </div>

        {/* Metric bubbles — desktop/tablet only */}
        {BUBBLE_POSITIONS.map((pos, i) => {
          const b = bubbles[i]
          if (!b) return null
          return (
            <div key={b.label} className="hidden sm:block">
              <MetricBubble
                value={b.value}
                label={b.label}
                icon={b.icon}
                color={b.color}
                size={b.size}
                loading={loading}
                style={{ ...pos, animationDelay: `${i * 1.1}s` }}
              />
            </div>
          )
        })}

        {/* Mobile metrics strip */}
        <div className="flex sm:hidden absolute bottom-9 left-0 right-0 px-6 justify-between z-10">
          {bubbles.map(b => (
            <div key={b.label} className="flex flex-col items-center gap-0.5">
              {loading
                ? <div className="w-7 h-3 rounded shimmer" />
                : <p className="font-black font-mono text-[13px] leading-none" style={{ color: b.color }}>{b.value ?? '—'}</p>
              }
              <p className="text-[8px] text-slate-500 font-semibold uppercase tracking-wide">{b.label}</p>
            </div>
          ))}
        </div>

        {/* Insights card — floating left, hidden on mobile */}
        <div
          className="hidden sm:block absolute z-20 rounded-2xl p-4"
          style={{
            top: 12, left: 12, width: 204, borderRadius: 16,
            background: 'rgba(255,255,255,0.92)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            boxShadow: '0 8px 28px rgba(100,100,160,0.14)',
            border: '1px solid rgba(255,255,255,0.96)',
          }}
        >
          <div className="flex items-center gap-2 mb-2">
            <div className="w-6 h-6 rounded-lg flex items-center justify-center"
              style={{ background: '#f1f5f9', border: '1px solid #e2e8f0' }}>
              <Lightbulb size={11} className="text-slate-600" />
            </div>
            <span className="text-[12px] font-bold text-slate-800">Insights</span>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">{insightText}</p>
          <div className="flex gap-1 mt-2.5">
            <div className="w-4 h-1 rounded-full bg-slate-700" />
            <div className="w-1 h-1 rounded-full bg-slate-200" />
            <div className="w-1 h-1 rounded-full bg-slate-200" />
          </div>
        </div>

        {/* Risk posture card — floating right, hidden on mobile */}
        <div
          className="hidden sm:block absolute z-20 rounded-2xl p-4"
          style={{
            top: '50%', right: '3%', width: 172, transform: 'translateY(-50%)',
            background: 'rgba(255,255,255,0.92)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            boxShadow: '0 8px 28px rgba(100,100,160,0.14)',
            border: '1px solid rgba(255,255,255,0.96)',
          }}
        >
          <div className="flex items-center gap-1.5 mb-2.5">
            <Gauge size={11} className="text-slate-400" />
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Top-User Risk</span>
          </div>
          <div className="flex h-2 rounded-full overflow-hidden gap-0.5 mb-2.5">
            {data.users.length === 0
              ? <div className="flex-1 rounded-full bg-slate-100" />
              : riskDistribution.map(d => d.pct > 0 && (
                <div key={d.key} style={{ width: `${d.pct}%`, background: d.color }} />
              ))}
          </div>
          <div className="space-y-1.5">
            {riskDistribution.map(d => (
              <div key={d.key} className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full shrink-0" style={{ background: d.color }} />
                  <span className="text-[10px] text-slate-500 font-medium">{d.key}</span>
                </div>
                <span className="text-[10px] font-bold text-slate-700">{loading ? '—' : `${d.pct}%`}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom status */}
        <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            connStatus === 'live'        ? 'bg-emerald-400 animate-pulse' :
            connStatus === 'offline'     ? 'bg-red-400' :
                                          'bg-amber-400 animate-pulse'
          }`} />
          <span className={`text-[10px] font-semibold tracking-wider whitespace-nowrap ${
            connStatus === 'live'    ? 'text-emerald-600' :
            connStatus === 'offline' ? 'text-red-500'     :
                                       'text-amber-500'
          }`}>
            {connStatus === 'live'    ? 'LIVE · BTI Platform Active' :
             connStatus === 'offline' ? 'OFFLINE · Backend Unreachable' :
                                       'CONNECTING...'}
          </span>
        </div>
      </div>

      {/* ── Bottom section ── */}
      <div className="space-y-4">

        {/* Row 1: At-Risk Users + Recent Incidents */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">

          {/* At-Risk Users — wider */}
          <Card
            className="lg:col-span-2"
            icon={AlertTriangle}
            iconColor="#ea580c"
            title="Top At-Risk Users"
            bodyClass=""
            right={
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-text-muted">{data.users.length} total</span>
                <button onClick={() => navigate('/heatmap')}
                  className="text-[11px] font-semibold text-text-secondary hover:text-text-primary transition-colors">
                  View heatmap
                </button>
              </div>
            }
          >
            <div className="divide-y" style={{ borderColor: '#f1f5f9' }}>
              {loading ? Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="px-5 py-3 flex items-center gap-3">
                  <Skeleton height={34} className="w-8 rounded-full" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton height={13} className="w-32" />
                    <Skeleton height={10} className="w-20" />
                  </div>
                  <Skeleton height={18} className="w-16" />
                </div>
              )) : data.users.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <CheckCircle2 size={28} className="text-risk-low mx-auto mb-2 opacity-40" />
                  <p className="text-text-muted text-sm">No at-risk users detected</p>
                </div>
              ) : data.users.slice(0, 8).map((u, idx) => (
                <div
                  key={u.user_id}
                  onClick={() => navigate(`/users/${u.user_id}`)}
                  className="flex items-center gap-4 px-5 py-3 hover:bg-bg-800 cursor-pointer transition-colors group"
                >
                  <span className="w-5 text-[11px] font-bold text-text-muted text-right shrink-0">{idx + 1}</span>
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0"
                    style={{
                      background: BAND_BG[u.risk_band] || '#f1f5f9',
                      color: BAND_COLORS[u.risk_band] || '#94a3b8',
                      border: `1.5px solid ${BAND_COLORS[u.risk_band] || '#e2e8f0'}`,
                    }}
                  >
                    {(u.user_id || '?').replace(/[^a-zA-Z]/g, '')[0]?.toUpperCase() || '#'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-text-primary truncate">{u.user_id}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="w-24 h-1.5 bg-bg-700 rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all"
                          style={{ width: `${u.display_score || 0}%`, background: scoreColor(u.display_score) }} />
                      </div>
                      <span className="font-mono text-[10px] font-bold" style={{ color: scoreColor(u.display_score) }}>{u.display_score}</span>
                    </div>
                  </div>
                  <RiskBadge band={u.risk_band} />
                  <ChevronRight size={13} className="text-text-muted shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
              ))}
            </div>
          </Card>

          {/* Recent Incidents */}
          <Card
            icon={Target}
            iconColor="#dc2626"
            title="Recent Incidents"
            bodyClass=""
            right={
              <button onClick={() => navigate('/incidents')}
                className="text-[11px] font-semibold text-text-secondary hover:text-text-primary transition-colors">
                View all
              </button>
            }
          >
            <div className="divide-y" style={{ borderColor: '#f1f5f9' }}>
              {loading ? Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="px-4 py-3 space-y-1.5">
                  <Skeleton height={12} className="w-full" />
                  <Skeleton height={10} className="w-1/2" />
                </div>
              )) : data.incidents.length === 0 ? (
                <div className="px-4 py-12 text-center">
                  <Shield size={24} className="text-risk-low mx-auto mb-2 opacity-40" />
                  <p className="text-text-muted text-sm">No incidents yet</p>
                </div>
              ) : data.incidents.map((inc) => {
                const sev = (inc.severity || 'LOW').toUpperCase()
                const col = BAND_COLORS[sev] || '#94a3b8'
                return (
                  <div
                    key={inc.id}
                    onClick={() => navigate(`/incidents/${inc.id}`)}
                    className="relative flex items-center gap-3 px-4 py-3 hover:bg-bg-800 cursor-pointer transition-colors group"
                  >
                    <div className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full" style={{ background: col }} />
                    <div className="flex-1 min-w-0 pl-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[12px] font-semibold text-text-primary truncate">{inc.title || `Case #${inc.id}`}</p>
                        <span className={`${riskBandClass(sev)} shrink-0 text-[9px]`}>{sev}</span>
                      </div>
                      <p className="text-[10px] text-text-muted mt-0.5">{formatDate(inc.created_at)}</p>
                    </div>
                    <ChevronRight size={12} className="text-text-muted shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                )
              })}
            </div>
          </Card>

        </div>

        {/* Row 2: Alert Activity — full width, split layout */}
        <Card
          icon={Activity}
          iconColor="#ea580c"
          title="Alert Activity"
          bodyClass=""
          right={<span className="text-[11px] text-text-muted">Last 30 days</span>}
        >
          <div className="grid grid-cols-1 sm:grid-cols-4">
            {/* Stats column */}
            <div className="flex sm:flex-col justify-around sm:justify-center gap-4 sm:gap-6 px-6 py-5 sm:py-6 border-b sm:border-b-0 sm:border-r" style={{ borderColor: '#f1f5f9' }}>
              {[
                { label: 'Total Alerts',  value: data.alerts.length, color: '#0f172a', icon: Siren },
                { label: 'Crit / High',   value: critAndHigh,        color: '#ea580c', icon: AlertTriangle },
                { label: 'Total Cases',   value: data.incidents.length, color: '#ea580c', icon: Target },
              ].map(s => (
                <div key={s.label} className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                    <s.icon size={11} style={{ color: s.color }} />
                    <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wide">{s.label}</span>
                  </div>
                  <p className="font-black text-2xl leading-none" style={{ color: s.color }}>{loading ? '—' : s.value}</p>
                </div>
              ))}
            </div>
            {/* Chart column */}
            <div className="sm:col-span-3 p-4 sm:p-5">
              {loading ? (
                <Skeleton height={160} className="w-full rounded-xl" />
              ) : alertTrend.length === 0 ? (
                <div className="h-40 flex flex-col items-center justify-center text-center">
                  <TrendingUp size={22} className="text-text-muted mb-2 opacity-40" />
                  <p className="text-text-muted text-sm">No alert data yet</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={160}>
                  <AreaChart data={alertTrend} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <defs>
                      <linearGradient id="alertGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#ef4444" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} />
                    <Area type="monotone" dataKey="count" stroke="#ef4444" strokeWidth={2}
                      fill="url(#alertGrad)"
                      dot={{ r: 3, fill: '#ef4444', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#ef4444', strokeWidth: 0 }} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </Card>

      </div>
    </AppLayout>
  )
}
