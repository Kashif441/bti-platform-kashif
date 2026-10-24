import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts'

const BANDS = [
  { min: 80, label: 'CRITICAL', color: '#dc2626' },
  { min: 60, label: 'HIGH',     color: '#ea580c' },
  { min: 40, label: 'MEDIUM',   color: '#ca8a04' },
  { min: 0,  label: 'LOW',      color: '#16a34a' },
]
const bandOf = (s) => BANDS.find(b => s >= b.min)

const SIGNALS = [
  ['signal_a', 'A · ML anomaly'],
  ['signal_b', 'B · Baseline deviation'],
  ['signal_c', 'C · Context'],
  ['signal_d', 'D · Asset tier'],
]

function HistoryTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const b = bandOf(p.display_score)
  return (
    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: '10px 14px', boxShadow: '0 12px 32px rgba(0,0,0,0.12)', minWidth: 200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: '#64748b' }}>{p.label}</span>
        <span style={{ fontSize: 13, fontWeight: 800, color: b.color }}>{p.display_score} <span style={{ fontSize: 9 }}>{b.label}</span></span>
      </div>
      {SIGNALS.map(([k, label]) => (
        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 11, color: '#475569' }}>
          <span>{label}</span>
          <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#0f172a' }}>{(p[k] ?? 0).toFixed(2)}</span>
        </div>
      ))}
    </div>
  )
}

export default function RiskHistoryChart({ data = [] }) {
  if (!data.length) return (
    <div className="flex items-center justify-center h-48 text-sm" style={{ color: '#94a3b8' }}>
      No risk history yet
    </div>
  )

  const rows = data.map(d => ({
    ...d,
    ts: d.computed_at,
    date: (d.computed_at || '').slice(0, 10),
    label: (d.computed_at || '').slice(0, 16).replace('T', ' '),
  }))
  const latest = rows[rows.length - 1]
  const peak = rows.reduce((m, d) => (d.display_score > m.display_score ? d : m), rows[0])
  const dayTicks = rows.filter((d, i) => i === 0 || d.date !== rows[i - 1].date).map(d => d.ts)

  return (
    <div>
      <div className="flex gap-2 flex-wrap mb-3">
        {[
          { label: 'Latest', value: latest.display_score, color: bandOf(latest.display_score).color },
          { label: 'Peak', value: `${peak.display_score} on ${peak.date.slice(5)}`, color: bandOf(peak.display_score).color },
          { label: 'Data points', value: rows.length, color: '#0f172a' },
        ].map(p => (
          <div key={p.label} className="text-[11px] rounded-lg px-2.5 py-1" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
            <span style={{ color: '#94a3b8' }}>{p.label} </span>
            <span className="font-bold font-mono" style={{ color: p.color }}>{p.value}</span>
          </div>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={220} minWidth={0}>
        <AreaChart data={rows} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="gRisk" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f172a" stopOpacity={0.16} />
              <stop offset="100%" stopColor="#0f172a" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="4 4" stroke="#f1f5f9" vertical={false} />
          <XAxis dataKey="ts" ticks={dayTicks} interval="preserveStartEnd" tickFormatter={t => (t || '').slice(5, 10)}
            tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={{ stroke: '#e2e8f0' }} tickLine={false} minTickGap={16} />
          <YAxis domain={[0, 100]} ticks={[0, 40, 60, 80, 100]} tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} width={36} />
          <Tooltip content={<HistoryTooltip />} cursor={{ stroke: '#e2e8f0', strokeDasharray: '4 2' }} />
          {BANDS.slice(0, 3).map(b => (
            <ReferenceLine key={b.label} y={b.min} stroke={b.color} strokeOpacity={0.5} strokeDasharray="5 4"
              label={{ value: b.label, position: 'insideTopRight', fontSize: 9, fill: b.color, fontWeight: 700 }} />
          ))}
          <Area type="monotone" dataKey="display_score" name="Risk score" stroke="#0f172a" strokeWidth={2.5} fill="url(#gRisk)"
            dot={rows.length <= 20 ? { r: 3, fill: '#0f172a' } : false} activeDot={{ r: 6, fill: '#fff', stroke: '#0f172a', strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
