import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';

export default function BaselineBarChart({ baselineData }) {
  const data = Array.isArray(baselineData) && baselineData.length > 0 ? baselineData : [];

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0 }}>Behavioral Baseline Deviation (M2)</h3>
        <span style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 600 }}>Signal B Comparison</span>
      </div>
      <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '1rem' }}>
        User observed behavior vs. 14-day peer baseline (Signal B dimensions).
      </p>

      {data.length === 0 ? (
        <div style={{ height: 240, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '13px' }}>
          Establishing baseline metrics across 14-day historical window...
        </div>
      ) : (
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 10, right: 20, left: -10, bottom: 25 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis
                dataKey="dimension"
                stroke="#94A3B8"
                fontSize={11}
                interval={0}
                tick={{ fill: '#cbd5e1', fontSize: 10 }}
              />
              <YAxis stroke="#94A3B8" fontSize={11} />
              <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', borderRadius: '8px', color: '#fff' }} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
              <Bar dataKey="baseline" name="14-Day Baseline" fill="#38BDF8" opacity={0.7} radius={[4, 4, 0, 0]} barSize={24} />
              <Bar dataKey="user"     name="Current Session" fill="#EF4444" opacity={0.9} radius={[4, 4, 0, 0]} barSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
