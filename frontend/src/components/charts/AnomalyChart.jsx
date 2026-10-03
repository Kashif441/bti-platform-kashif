import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine, ReferenceDot
} from 'recharts'

const C = {
  signal:    '#4f46e5',
  if:        '#ef4444',
  lstm:      '#8b5cf6',
  threshold: '#f59e0b',
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const signal = payload.find(p => p.dataKey === 'signal_a')
  const risk = signal?.value >= 0.85 ? { label: 'CRITICAL', color: '#dc2626' }
             : signal?.value >= 0.75 ? { label: 'HIGH',     color: '#ea580c' }
             : signal?.value >= 0.50 ? { label: 'MEDIUM',   color: '#ca8a04' }
             :                         { label: 'LOW',       color: '#16a34a' }

  return (
    <div style={{
      background: '#fff',
      border: '1px solid #e5e7eb',
      borderRadius: 12,
      padding: '12px 16px',
      boxShadow: '0 12px 32px rgba(0,0,0,0.12)',
      minWidth: 190,
      fontFamily: 'Inter, sans-serif',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: '#999' }}>{label}</span>
        <span style={{
          fontSize: 9, fontWeight: 700, color: risk.color,
          background: risk.color + '18', border: `1px solid ${risk.color}33`,
          borderRadius: 99, padding: '2px 7px', letterSpacing: '.04em'
        }}>{risk.label}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {payload.map(p => (
          <div key={p.dataKey} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: p.color, flexShrink: 0 }} />
            <span style={{ fontSize: 11, color: '#666', flex: 1 }}>{p.name}</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#111', fontFamily: 'JetBrains Mono, monospace' }}>
              {(p.value * 100).toFixed(1)}<span style={{ fontSize: 9, color: '#aaa', fontWeight: 400 }}>%</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function LegendItem({ color, label, dashed, thick }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <svg width="22" height="10">
        <line x1="0" y1="5" x2="22" y2="5"
          stroke={color} strokeWidth={thick ? 3 : 2}
          strokeDasharray={dashed ? '5 3' : undefined}
          strokeLinecap="round" />
        {!dashed && <circle cx="11" cy="5" r="3" fill={color} />}
      </svg>
      <span style={{ fontSize: 11, color: '#666', fontWeight: 500 }}>{label}</span>
    </div>
  )
}

export default function AnomalyChart({ data = [] }) {
  if (!data.length) return (
    <div className="flex items-center justify-center h-48 text-text-muted text-sm">
      No timeline data available
    </div>
  )

  const hasIF   = data.some(d => d.if_score   != null && Math.abs(d.if_score   - d.signal_a) > 0.001)
  const hasLSTM = data.some(d => d.lstm_score != null && Math.abs(d.lstm_score - d.signal_a) > 0.001)

  const latest = data[data.length - 1]
  const peak   = Math.max(...data.map(d => d.signal_a || 0))
  const peakPt = data.find(d => d.signal_a === peak)

  return (
    <div>
      {/* Summary pills */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 11, color: '#555', background: '#f8f8f8', border: '1px solid #ebebeb', borderRadius: 8, padding: '4px 10px' }}>
          <span style={{ color: '#aaa' }}>Current Anomaly Signal </span>
          <span style={{ fontWeight: 700, color: C.signal, fontFamily: 'monospace' }}>{((latest?.signal_a || 0) * 100).toFixed(1)}%</span>
        </div>
        <div style={{ fontSize: 11, color: '#555', background: '#f8f8f8', border: '1px solid #ebebeb', borderRadius: 8, padding: '4px 10px' }}>
          <span style={{ color: '#aaa' }}>Peak Anomaly Signal </span>
          <span style={{ fontWeight: 700, color: '#dc2626', fontFamily: 'monospace' }}>{(peak * 100).toFixed(1)}%</span>
        </div>
        <div style={{ fontSize: 11, color: '#555', background: '#f8f8f8', border: '1px solid #ebebeb', borderRadius: 8, padding: '4px 10px' }}>
          <span style={{ color: '#aaa' }}>Data Points </span>
          <span style={{ fontWeight: 700, color: '#111' }}>{data.length}</span>
        </div>
        <div style={{ fontSize: 11, background: peak >= 0.75 ? '#fef2f2' : '#f0fdf4', border: `1px solid ${peak >= 0.75 ? '#fecaca' : '#bbf7d0'}`, borderRadius: 8, padding: '4px 10px' }}>
          <span style={{ fontWeight: 700, color: peak >= 0.75 ? '#dc2626' : '#16a34a' }}>
            {peak >= 0.85 ? '⚠ Critical Zone' : peak >= 0.75 ? '⚠ Above Threshold' : '✓ Below Threshold'}
          </span>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={230}>
        <AreaChart data={data} margin={{ top: 10, right: 20, left: -4, bottom: 0 }}>
          <defs>
            <linearGradient id="gSignal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor={C.signal} stopOpacity={0.18} />
              <stop offset="100%" stopColor={C.signal} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gIF" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor={C.if} stopOpacity={0.10} />
              <stop offset="100%" stopColor={C.if} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gLSTM" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor={C.lstm} stopOpacity={0.10} />
              <stop offset="100%" stopColor={C.lstm} stopOpacity={0} />
            </linearGradient>
            {/* Danger zone above threshold */}
            <linearGradient id="gDanger" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#ef4444" stopOpacity={0.06} />
              <stop offset="100%" stopColor="#ef4444" stopOpacity={0} />
            </linearGradient>
          </defs>

          <CartesianGrid strokeDasharray="4 4" stroke="#f3f3f3" vertical={false} />

          <XAxis
            dataKey="date"
            tick={{ fill: '#bbb', fontSize: 10, fontFamily: 'Inter' }}
            axisLine={{ stroke: '#ebebeb' }}
            tickLine={false}
            dy={6}
          />
          <YAxis
            domain={[0, 1]}
            tick={{ fill: '#bbb', fontSize: 10, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={v => `${Math.round(v * 100)}%`}
            width={38}
          />

          <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#e0e0e0', strokeWidth: 1.5, strokeDasharray: '4 2' }} />

          {/* Threshold reference line */}
          <ReferenceLine
            y={0.75}
            stroke={C.threshold}
            strokeDasharray="6 3"
            strokeWidth={1.5}
            label={{ value: 'Threshold 75%', position: 'insideTopRight', fontSize: 10, fill: C.threshold, fontWeight: 600, dy: -6 }}
          />

          {/* Individual model lines */}
          {hasIF && (
            <Area type="monotoneX" dataKey="if_score" name="Isolation Forest"
              stroke={C.if} strokeWidth={1.5} fill="url(#gIF)"
              dot={false} activeDot={{ r: 5, fill: '#fff', stroke: C.if, strokeWidth: 2 }} />
          )}
          {hasLSTM && (
            <Area type="monotoneX" dataKey="lstm_score" name="LSTM Autoencoder"
              stroke={C.lstm} strokeWidth={1.5} fill="url(#gLSTM)"
              dot={false} activeDot={{ r: 5, fill: '#fff', stroke: C.lstm, strokeWidth: 2 }} />
          )}

          {/* Main fused signal */}
          <Area type="monotoneX" dataKey="signal_a" name="Signal A"
            stroke={C.signal} strokeWidth={3} fill="url(#gSignal)"
            dot={false} activeDot={{ r: 6, fill: '#fff', stroke: C.signal, strokeWidth: 2.5 }} />

          {/* Peak marker */}
          {peakPt && (
            <ReferenceDot x={peakPt.date} y={peak} r={5}
              fill={peak >= 0.75 ? '#dc2626' : C.signal}
              stroke="#fff" strokeWidth={2} />
          )}
        </AreaChart>
      </ResponsiveContainer>

      {/* Legend */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 18, flexWrap: 'wrap', marginTop: 10, paddingTop: 10, borderTop: '1px solid #f3f3f3' }}>
        <LegendItem color={C.signal} label="Signal A (Fused)" thick />
        {hasIF   && <LegendItem color={C.if}   label="Isolation Forest" />}
        {hasLSTM && <LegendItem color={C.lstm} label="LSTM Autoencoder" />}
        <LegendItem color={C.threshold} label="Alert Threshold" dashed />
      </div>
    </div>
  )
}
