import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from 'recharts';

export default function SHAPWaterfallChart({ features }) {
  const rawList = Array.isArray(features) && features.length > 0 ? features : [];

  // Detect if backend provided raw byte magnitudes instead of normalized SHAP weights
  const maxRaw = Math.max(...rawList.map(f => Math.abs(Number(f.shap_value) || 0)), 1);
  const needsNormalization = maxRaw > 2.0;

  const data = rawList.map(f => {
    const rawVal = Number(f.shap_value) || 0;
    // Scale proportionally to [0.05, 0.45] if raw unnormalized numbers were stored
    const displayVal = needsNormalization
      ? Number(((Math.abs(rawVal) / maxRaw) * 0.42 + 0.05).toFixed(3))
      : Number(Math.abs(rawVal).toFixed(3));

    // Format human-friendly observed value (e.g. convert raw bytes to MB)
    let obs = f.observed_value;
    if (typeof obs === 'number' && obs >= 1048576) {
      obs = `${(obs / (1024 * 1024)).toFixed(1)} MB`;
    } else if (typeof obs === 'number' && obs >= 1024) {
      obs = `${(obs / 1024).toFixed(1)} KB`;
    } else if (obs === null || obs === undefined) {
      obs = 'Observed';
    }

    return {
      name: f.feature ? f.feature.replace(/_/g, ' ') : 'feature',
      value: displayVal,
      direction: f.direction || (rawVal >= 0 ? 'increased_risk' : 'reduced_risk'),
      observed: String(obs)
    };
  });

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0 }}>XAI Feature Attribution (SHAP)</h3>
        <span style={{ fontSize: '11px', color: '#a855f7', fontWeight: 600 }}>M5 Neural Explainability</span>
      </div>
      <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '1rem' }}>
        Ranked behavioral features driving the threat risk score.
      </p>

      {data.length === 0 ? (
        <div style={{ height: 240, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '13px' }}>
          No anomalous feature deviations recorded.
        </div>
      ) : (
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis
                type="number"
                stroke="#94A3B8"
                fontSize={11}
                domain={[0, Math.max(0.5, ...data.map(d => d.value))]}
                tickFormatter={v => v.toFixed(2)}
              />
              <YAxis
                dataKey="name"
                type="category"
                stroke="#94A3B8"
                fontSize={11}
                width={140}
                tick={{ fill: '#cbd5e1' }}
              />
              <Tooltip
                formatter={(val, name, item) => [`Attribution Weight: +${val}`, `Observed: ${item.payload.observed}`]}
                contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', borderRadius: '8px', color: '#fff' }}
              />
              <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18}>
                {data.map((e, i) => (
                  <Cell key={i} fill={e.direction === 'reduced_risk' ? '#10B981' : '#EF4444'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
