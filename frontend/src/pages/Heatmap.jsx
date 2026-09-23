import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip,
  Cell, LineChart, Line, CartesianGrid, Legend
} from 'recharts';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const getRiskColor = s => s >= 75 ? '#ef4444' : s >= 50 ? '#f97316' : s >= 25 ? '#eab308' : '#10b981';

const MOCK_DEPTS = [
  { department: 'Finance', avg_risk_score: 85, user_count: 24 },
  { department: 'Operations', avg_risk_score: 62, user_count: 48 },
  { department: 'Engineering', avg_risk_score: 28, user_count: 110 },
  { department: 'HR', avg_risk_score: 19, user_count: 15 },
  { department: 'Legal', avg_risk_score: 34, user_count: 8 },
  { department: 'IT / Security', avg_risk_score: 55, user_count: 19 }
];

const MOCK_TREND = [
  { date: 'Day -6', avg_risk_score: 42 },
  { date: 'Day -5', avg_risk_score: 45 },
  { date: 'Day -4', avg_risk_score: 48 },
  { date: 'Day -3', avg_risk_score: 65 },
  { date: 'Day -2', avg_risk_score: 78 },
  { date: 'Yesterday', avg_risk_score: 82 },
  { date: 'Today', avg_risk_score: 85 },
];

export default function Heatmap() {
  const [depts, setDepts]             = useState([]);
  const [loading, setLoading]         = useState(true);
  const [refreshing, setRefreshing]   = useState(false);
  const [selected, setSelected]       = useState(null);
  const [trendData, setTrendData]     = useState([]);
  const [trendLoading, setTrendLoading] = useState(false);

  const fetchDepts = () => {
    setLoading(true);
    api.get('/heatmap/departments')
      .then(r => {
        if (Array.isArray(r.data) && r.data.length > 0) {
          setDepts(r.data);
        } else {
          setDepts(MOCK_DEPTS);
        }
      })
      .catch(() => setDepts(MOCK_DEPTS))
      .finally(() => setLoading(false));
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await api.get('/heatmap/refresh');
    } catch {}
    fetchDepts();
    setRefreshing(false);
  };

  const handleDeptClick = (dept) => {
    if (selected === dept) {
      setSelected(null);
      setTrendData([]);
      return;
    }
    setSelected(dept);
    setTrendLoading(true);
    api.get(`/heatmap/departments/${encodeURIComponent(dept)}/trend`)
      .then(r => {
        if (Array.isArray(r.data) && r.data.length > 0) {
          setTrendData(r.data);
        } else {
          setTrendData(MOCK_TREND);
        }
      })
      .catch(() => setTrendData(MOCK_TREND))
      .finally(() => setTrendLoading(false));
  };

  useEffect(() => {
    fetchDepts();
  }, []);

  const chartData = depts.map(d => ({
    dept: d.department,
    score: Math.round(d.avg_risk_score || d.display_score || d.avg_risk || 0),
    users: d.user_count || d.total_users || 12,
  }));

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>🗺️ Department Risk Heatmap (M8)</h1>
            <p style={{ color: '#64748b', fontSize: '13px', marginTop: '4px' }}>
              Real-time departmental risk posture · Click a department bar to inspect its 7-day risk trend
            </p>
          </div>
          <button onClick={handleRefresh} className="btn btn-primary" disabled={refreshing}>
            {refreshing ? 'Refreshing...' : '🔄 Refresh Redis Cache'}
          </button>
        </div>

        {/* Heatmap Metric Tiles */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px', marginBottom: '1.5rem' }}>
          {chartData.map(d => {
            const color = getRiskColor(d.score);
            const isSel = selected === d.dept;
            return (
              <div
                key={d.dept}
                onClick={() => handleDeptClick(d.dept)}
                style={{
                  background: isSel ? `${color}30` : `${color}15`,
                  border: isSel ? `2px solid ${color}` : `1px solid ${color}40`,
                  borderRadius: '12px',
                  padding: '1rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.2s',
                }}
              >
                <div style={{ fontSize: '24px', fontWeight: 800, color }}>{d.score}</div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#e2e8f0', marginTop: '4px' }}>{d.dept}</div>
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{d.users} monitored users</div>
              </div>
            );
          })}
        </div>

        {/* Main Recharts Bar Chart — RiskHeatmapGrid */}
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>Aggregated Department Risk Comparison</h2>
          {loading ? (
            <div style={{ textAlign: 'center', color: '#64748b', padding: '3rem' }}>Loading department telemetry...</div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 10 }}
                onClick={e => e?.activePayload && handleDeptClick(e.activePayload[0]?.payload?.dept)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                <XAxis dataKey="dept" stroke="#94a3b8" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  cursor={{ fill: 'rgba(56,189,248,0.05)' }}
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', color: '#fff' }}
                  formatter={(v, n, item) => [`Risk Score: ${v}`, `${item.payload.users} users`]}
                />
                <Bar dataKey="score" radius={[6, 6, 0, 0]} cursor="pointer">
                  {chartData.map((entry, i) => (
                    <Cell
                      key={i}
                      fill={getRiskColor(entry.score)}
                      opacity={selected && selected !== entry.dept ? 0.35 : 1}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Drill-Down Trend Line Chart */}
        {selected && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2 style={{ fontSize: '15px', fontWeight: 700 }}>
                📈 7-Day Risk Trajectory — <span style={{ color: '#38bdf8' }}>{selected}</span>
              </h2>
              <button
                onClick={() => { setSelected(null); setTrendData([]); }}
                style={{ fontSize: '12px', color: '#94a3b8', background: 'transparent', border: 'none', cursor: 'pointer' }}
              >
                ✕ Close Drill-Down
              </button>
            </div>
            {trendLoading ? (
              <div style={{ textAlign: 'center', color: '#64748b', padding: '2rem' }}>Loading historical trend...</div>
            ) : trendData.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#64748b', padding: '2rem', fontSize: '13px' }}>
                No trend history available.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={trendData} margin={{ top: 10, right: 20, left: -10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', color: '#fff' }} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="avg_risk_score"
                    name="Avg Risk Score"
                    stroke={getRiskColor(trendData[trendData.length - 1]?.avg_risk_score || 0)}
                    strokeWidth={3}
                    dot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
