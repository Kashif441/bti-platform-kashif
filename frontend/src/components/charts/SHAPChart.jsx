import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'

const RISK_COLOR    = '#ef4444'
const PROTECT_COLOR = '#22c55e'

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const d = payload[0]
  const isRisk = d?.payload?.direction === 'increased_risk'
  return (
    <div style={{
      background: '#fff', border: '1px solid #ebebeb', borderRadius: 10,
      padding: '10px 14px', boxShadow: '0 8px 24px rgba(0,0,0,0.10)', minWidth: 180,
      fontFamily: 'Inter, sans-serif',
    }}>
      <p style={{ fontSize: 12, fontWeight: 700, color: '#111', marginBottom: 6 }}>{label}</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ width: 10, height: 10, borderRadius: '50%', background: isRisk ? RISK_COLOR : PROTECT_COLOR }} />
        <span style={{ fontSize: 11, color: '#666' }}>{isRisk ? 'Increases Risk' : 'Reduces Risk'}</span>
      </div>
      <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 11, color: '#aaa' }}>SHAP Value</span>
        <span style={{ fontSize: 13, fontWeight: 800, color: isRisk ? RISK_COLOR : PROTECT_COLOR, fontFamily: 'monospace' }}>
          {isRisk ? '+' : '-'}{d.value?.toFixed(4)}
        </span>
      </div>
    </div>
  )
}

export default function SHAPChart({ features = [] }) {
  const data = features.slice(0, 8).map(f => ({
    name: f.feature?.replace(/_/g, ' ') || 'unknown',
    value: Math.abs(f.shap_value || 0),
    direction: f.direction,
    raw: f.shap_value || 0,
  })).sort((a, b) => b.value - a.value)

  const maxVal = Math.max(...data.map(d => d.value), 0.001)
  const riskCount = data.filter(d => d.direction === 'increased_risk').length

  return (
    <div>
      {/* Summary pills */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{
          fontSize: 11, fontWeight: 600, color: '#dc2626',
          background: '#fef2f2', border: '1px solid #fecaca',
          borderRadius: 99, padding: '3px 10px', display: 'flex', alignItems: 'center', gap: 5
        }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#dc2626', display: 'inline-block' }} />
          {riskCount} risk drivers
        </div>
        <div style={{
          fontSize: 11, fontWeight: 600, color: '#16a34a',
          background: '#f0fdf4', border: '1px solid #bbf7d0',
          borderRadius: 99, padding: '3px 10px', display: 'flex', alignItems: 'center', gap: 5
        }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#16a34a', display: 'inline-block' }} />
          {data.length - riskCount} protective
        </div>
        <div style={{
          fontSize: 11, color: '#888',
          background: '#f8f8f8', border: '1px solid #ebebeb',
          borderRadius: 99, padding: '3px 10px'
        }}>
          Top feature: <strong style={{ color: '#111' }}>{data[0]?.name || '—'}</strong>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={Math.max(180, data.length * 34)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="4 4" stroke="#f3f3f3" horizontal={false} />
          <XAxis
            type="number"
            domain={[0, maxVal * 1.1]}
            tick={{ fill: '#bbb', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={v => v.toFixed(2)}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fill: '#555', fontSize: 11, fontWeight: 500 }}
            axisLine={false}
            tickLine={false}
            width={100}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f8f8f8' }} />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={22}>
            {data.map((entry, i) => (
              <Cell
                key={i}
                fill={entry.direction === 'increased_risk' ? RISK_COLOR : PROTECT_COLOR}
                fillOpacity={1 - (i * 0.07)}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      {/* Legend */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 20, marginTop: 10, paddingTop: 10, borderTop: '1px solid #f3f3f3' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ width: 12, height: 12, borderRadius: 3, background: RISK_COLOR }} />
          <span style={{ fontSize: 11, color: '#666', fontWeight: 500 }}>Increases Risk</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ width: 12, height: 12, borderRadius: 3, background: PROTECT_COLOR }} />
          <span style={{ fontSize: 11, color: '#666', fontWeight: 500 }}>Reduces Risk</span>
        </div>
      </div>
    </div>
  )
}
