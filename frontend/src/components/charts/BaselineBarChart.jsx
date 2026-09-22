import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';

const MOCK_BASELINE = [
  { dimension: 'Login Hour',     user: 2,   baseline: 9.2  },
  { dimension: 'File Access',    user: 150, baseline: 10.5 },
  { dimension: 'Upload MB',      user: 220, baseline: 5.2  },
  { dimension: 'Directories',    user: 12,  baseline: 3.1  },
  { dimension: 'Failed Logins',  user: 0,   baseline: 0.2  },
];

export default function BaselineBarChart({ baselineData }) {
  // Use MOCK_BASELINE if baselineData is null or an empty array
  const data = (baselineData && baselineData.length > 0) ? baselineData : MOCK_BASELINE;

  return (
    <div className="card">
      <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '4px' }}>
        Behavioral Baseline Deviation (M2)
      </h3>
      <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '1rem' }}>
        User observed behavior vs. 14-day peer baseline (Signal B dimensions).
      </p>
      <div style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
            <XAxis dataKey="dimension" stroke="#94A3B8" fontSize={10} />
            <YAxis stroke="#94A3B8" fontSize={11} />
            <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', borderRadius: '8px', color: '#fff' }} />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
            <Bar dataKey="baseline" name="14-Day Baseline" fill="#38BDF8" opacity={0.6} radius={[4, 4, 0, 0]} />
            <Bar dataKey="user"     name="Current Session" fill="#EF4444" opacity={0.9} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
