import { useState, useMemo } from 'react'
import { Search, Clock, User, AlertTriangle, Activity, Shield, ChevronDown, ChevronUp, Tag, BarChart2, List } from 'lucide-react'
import {
  ScatterChart, Scatter, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Cell, ReferenceLine, Legend
} from 'recharts'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'
import { formatDate } from '../utils/format'

const utcDate = (iso) => iso ? new Date((!iso.endsWith('Z') && !iso.match(/[+-]\d{2}:\d{2}$/) ? iso + 'Z' : iso)) : null

const SUGGESTIONS = [
  'Show all pipeline events today',
  'Show critical risk users',
  'Find high risk events after hours',
  'Show all alerts this week',
  'Show incidents for user kashif',
  'Show all events for user MOUEED',
]

const BAND_META = {
  CRITICAL: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  HIGH:     { color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
  MEDIUM:   { color: '#ca8a04', bg: '#fefce8', border: '#fde047' },
  LOW:      { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}

function RiskBadge({ band }) {
  if (!band) return null
  const b = band.toUpperCase()
  const m = BAND_META[b]
  if (!m) return null
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, color: m.color,
      background: m.bg, border: `1px solid ${m.border}`,
      borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap',
    }}>{b}</span>
  )
}

function RiskScorePill({ score }) {
  if (!score) return null
  const color = score >= 75 ? '#dc2626' : score >= 60 ? '#ea580c' : score >= 40 ? '#ca8a04' : '#16a34a'
  return (
    <span style={{
      fontSize: 11, fontWeight: 800, color, fontFamily: 'monospace',
      background: '#fafafa', border: '1px solid #ebebeb',
      borderRadius: 8, padding: '2px 8px',
    }}>{Math.round(score)}/100</span>
  )
}

function CriteriaTag({ label, value }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 5,
      background: '#eef2ff', border: '1px solid #c7d2fe',
      borderRadius: 8, padding: '4px 10px',
    }}>
      <span style={{ fontSize: 10, color: '#818cf8', fontWeight: 700, textTransform: 'uppercase' }}>{label}</span>
      <span style={{ fontSize: 11, color: '#4338ca', fontWeight: 600 }}>{value}</span>
    </div>
  )
}

const BAND_COLORS_DOT = {
  // Risk bands
  CRITICAL:        '#dc2626',
  HIGH:            '#ea580c',
  MEDIUM:          '#ca8a04',
  LOW:             '#16a34a',
  // Sources / internal
  AUDIT:           '#6366f1',
  RISK_SCORE:      '#0891b2',
  ALERT:           '#e11d48',
  INCIDENT:        '#7c3aed',
  // Event types — each gets a distinct color
  FILE_ACCESS:     '#3b82f6',
  FILE_COPY:       '#0ea5e9',
  USER_LOGON:      '#10b981',
  USER_LOGOFF:     '#6b7280',
  HTTP_ACTIVITY:   '#8b5cf6',
  EMAIL_ACTIVITY:  '#f59e0b',
  VPN_CONNECTION:  '#06b6d4',
  SYSTEM_ACTIVITY: '#64748b',
  USB_DEVICE:      '#ef4444',
  NETWORK:         '#0891b2',
  PRINT:           '#d97706',
  CLOUD_UPLOAD:    '#7c3aed',
}

const CustomDot = (props) => {
  const { cx, cy, payload } = props
  const color = BAND_COLORS_DOT[payload.band] || '#94a3b8'
  return <circle cx={cx} cy={cy} r={6} fill={color} fillOpacity={0.8} stroke="#fff" strokeWidth={1.5} />
}

const CustomTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div style={{
      background: '#fff', border: '1px solid #ebebeb', borderRadius: 10,
      padding: '10px 14px', boxShadow: '0 4px 12px rgba(0,0,0,.08)', maxWidth: 240,
    }}>
      <p style={{ fontSize: 12, fontWeight: 700, color: '#111', marginBottom: 4 }}>{d.user}</p>
      <p style={{ fontSize: 11, color: '#888', marginBottom: 2 }}>{d.action}</p>
      {d.score != null && (
        <p style={{ fontSize: 11, color: BAND_COLORS_DOT[d.band] || '#888', fontWeight: 700 }}>
          Score: {Math.round(d.score)}/100
        </p>
      )}
      {d.band && (
        <p style={{ fontSize: 10, fontWeight: 600, color: BAND_COLORS_DOT[d.band] || '#aaa', textTransform: 'uppercase', marginTop: 2 }}>
          {d.band}
        </p>
      )}
      <p style={{ fontSize: 10, color: '#bbb', marginTop: 4 }}>{d.timeLabel}</p>
    </div>
  )
}

function VisualCanvas({ timeline }) {
  const points = useMemo(() => {
    return timeline
      .filter(r => r.timestamp)
      .map((r, i) => {
        const ts = utcDate(r.timestamp)
        const band = (r.risk_band || r.event_type || 'AUDIT').toUpperCase()
        return {
          x: ts.getTime(),
          y: r.risk_score != null ? r.risk_score : (band === 'CRITICAL' ? 85 : band === 'HIGH' ? 65 : band === 'MEDIUM' ? 45 : 20),
          band,
          user: r.user_id,
          action: r.action,
          score: r.risk_score,
          source: r.source,
          timeLabel: ts.toLocaleString(),
          id: r.id || i,
        }
      })
      .sort((a, b) => a.x - b.x)
  }, [timeline])

  const bandGroups = useMemo(() => {
    const groups = {}
    for (const p of points) {
      if (!groups[p.band]) groups[p.band] = []
      groups[p.band].push(p)
    }
    return groups
  }, [points])

  const xMin = points.length ? points[0].x : 0
  const xMax = points.length ? points[points.length - 1].x : 1

  const formatXAxis = (ts) => {
    if (!ts) return ''
    const d = new Date(ts)
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  if (!points.length) return null

  const legendItems = Object.keys(bandGroups).map(band => ({
    value: band,
    type: 'circle',
    color: BAND_COLORS_DOT[band] || '#94a3b8',
  }))

  return (
    <div style={{
      background: '#fff', border: '1px solid #ebebeb', borderRadius: 14,
      padding: '18px 20px 10px', marginBottom: 14,
      boxShadow: '0 1px 3px rgba(0,0,0,.04)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <BarChart2 size={14} style={{ color: '#4f46e5' }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: '#111' }}>Investigation Canvas</span>
        <span style={{ fontSize: 11, color: '#bbb' }}>events plotted over time by risk score</span>
      </div>

      <ResponsiveContainer width="100%" height={220}>
        <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis
            dataKey="x"
            type="number"
            domain={[xMin, xMax]}
            tickFormatter={formatXAxis}
            tick={{ fontSize: 10, fill: '#bbb' }}
            tickLine={false}
            axisLine={false}
            scale="time"
          />
          <YAxis
            dataKey="y"
            type="number"
            domain={[0, 100]}
            tick={{ fontSize: 10, fill: '#bbb' }}
            tickLine={false}
            axisLine={false}
            label={{ value: 'Risk', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#ccc' } }}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: '3 3', stroke: '#e0e7ff' }} />
          <ReferenceLine y={75} stroke="#dc2626" strokeDasharray="4 2" strokeOpacity={0.3}
            label={{ value: 'CRITICAL', position: 'right', style: { fontSize: 9, fill: '#dc2626' } }} />
          <ReferenceLine y={55} stroke="#ea580c" strokeDasharray="4 2" strokeOpacity={0.3}
            label={{ value: 'HIGH', position: 'right', style: { fontSize: 9, fill: '#ea580c' } }} />
          <ReferenceLine y={35} stroke="#ca8a04" strokeDasharray="4 2" strokeOpacity={0.3}
            label={{ value: 'MEDIUM', position: 'right', style: { fontSize: 9, fill: '#ca8a04' } }} />

          {Object.entries(bandGroups).map(([band, pts]) => (
            <Scatter key={band} data={pts} shape={<CustomDot />} name={band} />
          ))}
        </ScatterChart>
      </ResponsiveContainer>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8, paddingLeft: 4, paddingTop: 8, borderTop: '1px solid #f3f3f3' }}>
        {legendItems.map(item => (
          <div key={item.value} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{
              width: 10, height: 10, borderRadius: '50%',
              background: item.color,
              border: `1.5px solid ${item.color}99`,
              boxShadow: `0 0 4px ${item.color}55`,
              flexShrink: 0,
            }} />
            <span style={{ fontSize: 10, color: '#555', fontWeight: 600 }}>{item.value.replace(/_/g, ' ')}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ResultCard({ r }) {
  const [expanded, setExpanded] = useState(false)
  const hasDetail = r.detail && Object.keys(r.detail).length > 0
  const riskScore = r.risk_score || (r.detail?.display_score)
  const riskBand  = r.risk_band  || (r.detail?.risk_band)

  return (
    <div style={{
      border: '1px solid #f0f0f0',
      borderLeft: riskBand ? `3px solid ${BAND_META[riskBand.toUpperCase()]?.color || '#ebebeb'}` : '1px solid #f0f0f0',
      borderRadius: 10, background: '#fff', marginBottom: 6,
      overflow: 'hidden',
    }}>
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: hasDetail ? 'pointer' : 'default' }}
        onClick={() => hasDetail && setExpanded(e => !e)}
      >
        {/* Avatar */}
        <div style={{
          width: 32, height: 32, borderRadius: 10, flexShrink: 0,
          background: riskBand ? (BAND_META[riskBand.toUpperCase()]?.bg || '#f0f0f0') : '#eef2ff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <User size={14} style={{ color: riskBand ? (BAND_META[riskBand.toUpperCase()]?.color || '#888') : '#4f46e5' }} />
        </div>

        {/* Main info */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 3 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#111' }}>{r.user_id}</span>
            <span style={{ fontSize: 10, color: '#bbb' }}>·</span>
            <span style={{
              fontSize: 10, fontWeight: 600, color: '#666',
              background: '#f5f5f5', border: '1px solid #ebebeb',
              borderRadius: 6, padding: '1px 6px', fontFamily: 'monospace',
            }}>{r.action}</span>
            {r.event_type && r.event_type !== 'AUDIT' && (
              <span style={{ fontSize: 10, color: '#0891b2', fontFamily: 'monospace' }}>{r.event_type}</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {r.resource && (
              <span style={{ fontSize: 11, color: '#888', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.resource}
              </span>
            )}
            {r.bytes && (
              <span style={{ fontSize: 11, color: '#aaa' }}>{(r.bytes / 1024).toFixed(1)} KB</span>
            )}
          </div>
          {r.timestamp && (
            <p style={{ fontSize: 10, color: '#bbb', marginTop: 3 }}>{formatDate(r.timestamp)}</p>
          )}
        </div>

        {/* Right side */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {riskScore && <RiskScorePill score={riskScore} />}
          {riskBand  && <RiskBadge band={riskBand} />}
          <span style={{
            fontSize: 9, color: '#ccc', background: '#fafafa',
            border: '1px solid #f0f0f0', borderRadius: 6, padding: '1px 5px',
          }}>{r.source || 'db'}</span>
          {hasDetail && (
            expanded ? <ChevronUp size={13} style={{ color: '#aaa' }} /> : <ChevronDown size={13} style={{ color: '#aaa' }} />
          )}
        </div>
      </div>

      {/* Expanded detail */}
      {expanded && hasDetail && (
        <div style={{ padding: '10px 16px 12px 60px', borderTop: '1px solid #f5f5f5', background: '#fafafa' }}>
          {Object.entries(r.detail).map(([k, v]) => (
            <div key={k} style={{ display: 'flex', gap: 10, marginBottom: 4 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: '#bbb', textTransform: 'uppercase', minWidth: 100 }}>{k.replace(/_/g, ' ')}</span>
              <span style={{ fontSize: 11, color: '#555' }}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function Hunt() {
  const [query, setQuery]     = useState('')
  const [result, setResult]   = useState(null)
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState([])
  const [viewMode, setViewMode] = useState('both') // 'both' | 'canvas' | 'list'

  const hunt = (q = query) => {
    const trimmed = q.trim()
    if (!trimmed) return
    setLoading(true)
    setHistory(h => [trimmed, ...h.filter(x => x !== trimmed)].slice(0, 6))
    api.post('/hunt/query', { query: trimmed, limit: 100 })
      .then(r => setResult(r.data))
      .catch(() => setResult({ timeline: [], matched_events_count: 0, extracted_criteria: {}, generated_sql_filter: '' }))
      .finally(() => setLoading(false))
  }

  const criteria  = result?.extracted_criteria || {}
  const timeline  = result?.timeline || []
  const keywords  = criteria.keywords || []

  const uniqueUsers  = [...new Set(timeline.map(r => r.user_id).filter(Boolean))]
  const criticalHits = timeline.filter(r => ['CRITICAL','HIGH'].includes((r.risk_band||'').toUpperCase())).length

  return (
    <AppLayout title="Threat Hunt" subtitle="Natural language behavioral event search">

      {/* Search box */}
      <div style={{
        background: '#fff', border: '1px solid #ebebeb', borderRadius: 14,
        padding: '20px', marginBottom: 16, boxShadow: '0 1px 3px rgba(0,0,0,.04)',
      }}>
        <p style={{ fontSize: 12, fontWeight: 600, color: '#888', marginBottom: 12 }}>
          Describe the threat behaviour you're hunting for in plain English
        </p>

        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#bbb', pointerEvents: 'none' }} />
            <input
              style={{
                width: '100%', border: '1.5px solid #ebebeb', borderRadius: 10,
                padding: '10px 14px 10px 36px', fontSize: 13, outline: 'none',
                fontFamily: 'Inter, sans-serif', boxSizing: 'border-box',
                transition: 'border .15s',
              }}
              placeholder="e.g. show critical risk users today, find events after hours for user kashif..."
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && hunt()}
              onFocus={e => e.target.style.border = '1.5px solid #4f46e5'}
              onBlur={e => e.target.style.border = '1.5px solid #ebebeb'}
            />
          </div>
          <button
            onClick={() => hunt()}
            disabled={loading || !query.trim()}
            style={{
              background: loading || !query.trim() ? '#e0e7ff' : '#4f46e5',
              color: loading || !query.trim() ? '#a5b4fc' : '#fff',
              border: 'none', borderRadius: 10, padding: '10px 20px',
              fontSize: 13, fontWeight: 600, cursor: loading || !query.trim() ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0,
              transition: 'all .15s',
            }}
          >
            {loading
              ? <span style={{ width: 14, height: 14, border: '2px solid #a5b4fc', borderTopColor: '#4f46e5', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.7s linear infinite' }} />
              : <Search size={14} />
            }
            Hunt
          </button>
        </div>

        {/* Suggestions */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
          {SUGGESTIONS.map(s => (
            <button
              key={s}
              onClick={() => { setQuery(s); hunt(s) }}
              style={{
                fontSize: 11, color: '#666', background: '#fafafa',
                border: '1px solid #ebebeb', borderRadius: 99, padding: '4px 10px',
                cursor: 'pointer', transition: 'all .12s',
              }}
              onMouseOver={e => { e.target.style.background = '#eef2ff'; e.target.style.color = '#4f46e5'; e.target.style.borderColor = '#c7d2fe' }}
              onMouseOut={e => { e.target.style.background = '#fafafa'; e.target.style.color = '#666'; e.target.style.borderColor = '#ebebeb' }}
            >
              {s}
            </button>
          ))}
        </div>

        {/* History */}
        {history.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <Clock size={11} style={{ color: '#ccc' }} />
            <span style={{ fontSize: 10, color: '#bbb', fontWeight: 600 }}>Recent:</span>
            {history.map(h => (
              <button
                key={h}
                onClick={() => { setQuery(h); hunt(h) }}
                style={{ fontSize: 11, color: '#4f46e5', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 2 }}
              >
                {h.length > 45 ? h.slice(0, 45) + '…' : h}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Loading */}
      {loading && (
        <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, padding: 20 }}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="shimmer" style={{ height: 52, borderRadius: 10, marginBottom: 8 }} />
          ))}
        </div>
      )}

      {/* Results */}
      {!loading && result && (
        <>
          {/* Parsed criteria + stats */}
          <div style={{
            background: '#fff', border: '1px solid #ebebeb', borderRadius: 12,
            padding: '14px 16px', marginBottom: 14,
            display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center',
            boxShadow: '0 1px 3px rgba(0,0,0,.04)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={13} style={{ color: '#4f46e5' }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: '#111' }}>
                {timeline.length} result{timeline.length !== 1 ? 's' : ''}
              </span>
            </div>

            {uniqueUsers.length > 0 && (
              <span style={{ fontSize: 11, color: '#888' }}>{uniqueUsers.length} unique user{uniqueUsers.length !== 1 ? 's' : ''}</span>
            )}
            {criticalHits > 0 && (
              <span style={{ fontSize: 11, fontWeight: 700, color: '#dc2626' }}>{criticalHits} high/critical hits</span>
            )}

            <div style={{ width: 1, height: 16, background: '#ebebeb' }} />

            {/* Parsed tags */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', flex: 1 }}>
              <Tag size={11} style={{ color: '#aaa' }} />
              {criteria.user_id     && <CriteriaTag label="user"     value={criteria.user_id} />}
              {criteria.time_filter && <CriteriaTag label="time"     value={criteria.time_filter} />}
              {criteria.hour_filter && <CriteriaTag label="hours"    value={criteria.hour_filter} />}
              {criteria.risk_band   && <CriteriaTag label="band"     value={criteria.risk_band} />}
              {keywords.map(k => <CriteriaTag key={k} label="keyword" value={k} />)}
              {!criteria.user_id && !criteria.time_filter && !criteria.hour_filter && keywords.length === 0 && (
                <span style={{ fontSize: 11, color: '#bbb', fontStyle: 'italic' }}>No specific criteria detected, showing all records</span>
              )}
            </div>

            {/* View toggle */}
            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
              {[
                { key: 'both',   icon: <><BarChart2 size={11} /><List size={11} /></>, label: 'Both' },
                { key: 'canvas', icon: <BarChart2 size={11} />, label: 'Canvas' },
                { key: 'list',   icon: <List size={11} />,       label: 'List'   },
              ].map(({ key, icon, label }) => (
                <button
                  key={key}
                  onClick={() => setViewMode(key)}
                  title={label}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 4,
                    fontSize: 11, fontWeight: 600,
                    color: viewMode === key ? '#4f46e5' : '#aaa',
                    background: viewMode === key ? '#eef2ff' : 'transparent',
                    border: viewMode === key ? '1px solid #c7d2fe' : '1px solid transparent',
                    borderRadius: 7, padding: '4px 8px', cursor: 'pointer',
                  }}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Investigation Canvas */}
          {timeline.length > 0 && viewMode !== 'list' && (
            <VisualCanvas timeline={timeline} />
          )}

          {/* Result list */}
          {timeline.length === 0 ? (
            <div style={{
              background: '#fff', border: '1px solid #ebebeb', borderRadius: 14,
              padding: '48px 24px', textAlign: 'center',
              boxShadow: '0 1px 3px rgba(0,0,0,.04)',
            }}>
              <Shield size={28} style={{ color: '#ccc', margin: '0 auto 12px' }} />
              <p style={{ fontSize: 13, fontWeight: 600, color: '#888', marginBottom: 4 }}>No matching events found</p>
              <p style={{ fontSize: 12, color: '#bbb' }}>Try a broader query or run the simulation to generate pipeline events.</p>
            </div>
          ) : viewMode !== 'canvas' ? (
            <div style={{ background: '#fff', border: '1px solid #ebebeb', borderRadius: 14, padding: '14px', boxShadow: '0 1px 3px rgba(0,0,0,.04)' }}>
              {timeline.map((r, i) => <ResultCard key={r.id || i} r={r} />)}
            </div>
          ) : null}
        </>
      )}

      {/* Empty state before search */}
      {!loading && !result && (
        <div style={{
          background: '#fff', border: '1px solid #ebebeb', borderRadius: 14,
          padding: '56px 24px', textAlign: 'center',
          boxShadow: '0 1px 3px rgba(0,0,0,.04)',
        }}>
          <Search size={32} style={{ color: '#e0e7ff', margin: '0 auto 16px' }} />
          <p style={{ fontSize: 14, fontWeight: 600, color: '#888', marginBottom: 6 }}>Start a hunt</p>
          <p style={{ fontSize: 12, color: '#bbb', maxWidth: 380, margin: '0 auto' }}>
            Type a natural language query above or click a suggestion to search across all monitored behavioral events.
          </p>
        </div>
      )}
    </AppLayout>
  )
}
