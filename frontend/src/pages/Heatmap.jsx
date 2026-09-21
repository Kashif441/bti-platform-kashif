import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip,
  Cell, LineChart, Line, CartesianGrid, Legend
} from 'recharts';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const getRiskColor = s => s>=75?'#ef4444':s>=50?'#f97316':s>=25?'#eab308':'#10b981';

export default function Heatmap() {
  const [depts, setDepts]         = useState([]);
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected]   = useState(null); // dept name for drill-down
  const [trendData, setTrendData] = useState([]);
  const [trendLoading, setTrendLoading] = useState(false);

  const fetchDepts = () => {
    setLoading(true);
    api.get('/heatmap/departments')
      .then(r => setDepts(r.data))
      .catch(() => setDepts([]))
      .finally(() => setLoading(false));
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await api.get('/heatmap/refresh').catch(() => {});
    fetchDepts();
    setRefreshing(false);
  };

  const handleDeptClick = (dept) => {
    if (selected === dept) { setSelected(null); setTrendData([]); return; }
    setSelected(dept);
    setTrendLoading(true);
    api.get(`/heatmap/departments/${encodeURIComponent(dept)}/trend`)
      .then(r => setTrendData(r.data))
      .catch(() => setTrendData([]))
      .finally(() => setTrendLoading(false));
  };

  useEffect(() => { fetchDepts(); }, []);

  const chartData = depts.map(d => ({
    dept: d.department,
    score: Math.round(d.avg_risk_score),
    users: d.user_count || 0,
  }));

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'26px', fontWeight:800 }}>Department Risk Heatmap</h1>
            <p style={{ color:'#64748b', fontSize:'13px', marginTop:'4px' }}>
              Click a department bar to drill into its 7-day risk trend
            </p>
          </div>
          <button onClick={handleRefresh} className="btn btn-primary" disabled={refreshing}>
            {refreshing ? 'Refreshing...' : '🔄 Refresh Cache'}
          </button>
        </div>

        {/* Main Recharts Bar Chart — RiskHeatmapGrid */}
        <div className="card" style={{ marginBottom:'1.5rem' }}>
          <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>Risk Heatmap Grid</h2>
          {loading ? (
            <div style={{ textAlign:'center', color:'#64748b', padding:'3rem' }}>Loading...</div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData} margin={{ top:10, right:20, left:-10, bottom:10 }}
                onClick={e => e?.activePayload && handleDeptClick(e.activePayload[0]?.payload?.dept)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                <XAxis dataKey="dept" stroke="#94a3b8" fontSize={11} />
                <YAxis domain={[0,100]} stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  cursor={{ fill:'rgba(56,189,248,0.05)' }}
                  contentStyle={{ backgroundColor:'#0f172a',borderColor:'#334155',borderRadius:'8px',color:'#fff' }}
                  formatter={(v,n,item) => [`Score: ${v}`, `${item.payload.users} users`]}
                />
                <Bar dataKey="score" radius={[6,6,0,0]} cursor="pointer">
                  {chartData.map((entry, i) => (
                    <Cell key={i}
                      fill={getRiskColor(entry.score)}
                      opacity={selected && selected!==entry.dept ? 0.35 : 1}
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
            <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'4px' }}>
              7-Day Risk Trend — {selected}
              <button onClick={() => { setSelected(null); setTrendData([]); }}
                style={{ marginLeft:'12px', fontSize:'11px', color:'#64748b',
                  background:'transparent', border:'none', cursor:'pointer' }}>✕ Close</button>
            </h2>
            {trendLoading ? (
              <div style={{ textAlign:'center', color:'#64748b', padding:'2rem' }}>Loading trend...</div>
            ) : trendData.length === 0 ? (
              <div style={{ textAlign:'center', color:'#64748b', padding:'2rem', fontSize:'13px' }}>
                No trend data available.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={trendData} margin={{ top:10, right:20, left:-10, bottom:5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis domain={[0,100]} stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor:'#0f172a',borderColor:'#334155',borderRadius:'8px',color:'#fff' }} />
                  <Legend wrapperStyle={{ fontSize:'12px' }} />
                  <Line type="monotone" dataKey="avg_risk_score" name="Avg Risk Score"
                    stroke={getRiskColor(trendData[trendData.length-1]?.avg_risk_score || 0)}
                    strokeWidth={3} dot={{ r:4 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
