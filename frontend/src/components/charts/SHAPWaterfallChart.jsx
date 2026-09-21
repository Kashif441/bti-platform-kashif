import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from 'recharts';

export default function SHAPWaterfallChart({ features }) {
  const data = (features || []).map(f => ({
    name: f.feature ? f.feature.replace(/_/g, ' ') : 'feature',
    value: f.shap_value ?? 0,
    direction: f.direction || 'increased_risk',
    observed: f.observed_value ?? 'N/A',
  }));

  return (
    <div className="card">
      <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '4px' }}>XAI Feature Attribution (SHAP)</h3>
      <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '1rem' }}>Ranked behavioral features driving the threat risk score.</p>
      <div style={{ height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
            <XAxis type="number" stroke="#94A3B8" fontSize={11} />
            <YAxis dataKey="name" type="category" stroke="#94A3B8" fontSize={11} width={130} />
            <Tooltip
              formatter={(val, name, item) => [`Impact: ${val}`, `Observed: ${item.payload.observed}`]}
              contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', borderRadius: '8px', color: '#fff' }}
            />
            <Bar dataKey="value" radius={[0, 4, 4, 0]}>
              {data.map((e, i) => (
                <Cell key={i} fill={e.direction === 'increased_risk' ? '#EF4444' : '#10B981'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
