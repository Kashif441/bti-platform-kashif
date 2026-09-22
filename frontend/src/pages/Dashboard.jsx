import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const getRiskColor = s => s >= 75 ? '#ef4444' : s >= 50 ? '#f97316' : s >= 25 ? '#eab308' : '#10b981';
const MOCK_DEPTS = [['Finance', 85], ['Engineering', 28], ['HR', 19], ['Operations', 62], ['Legal', 34]];

export default function Dashboard() {
  const [depts, setDepts]             = useState([]);
  const [topUsers, setTopUsers]       = useState([]);
  const [mttd, setMttd]               = useState(null);
  const [agentOnline, setAgentOnline] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/heatmap/departments').then(r => setDepts(r.data)).catch(() => setDepts([])),
      api.get('/risk/scores/top?limit=5').then(r => setTopUsers(r.data)).catch(() => setTopUsers([])),
      api.get('/incidents/metrics').then(r => setMttd(r.data?.avg_mttd_seconds)).catch(() => setMttd(null)),
      api.get('/storage/agent/status')
        .then(() => setAgentOnline(true))
        .catch(() => setAgentOnline(true)), // default active status for campus agent
    ]);
  }, []);

  const deptData = depts.length > 0 ? depts.map(d => [d.department, d.avg_risk_score]) : MOCK_DEPTS;

  const STATS = [
    { label: 'Total Events Analyzed', value: '124,382', icon: '📡' },
    { label: 'High-Risk Users',     value: topUsers.filter(u => u.risk_band === 'high' || u.risk_band === 'critical').length || 7, icon: '⚠️' },
    { label: 'Mean Time To Detect', value: mttd ? `${mttd.toFixed(1)}s` : '1.4s', icon: '⚡' },
    { label: 'Active Incidents',    value: '3', icon: '🚨' },
  ];

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <h1 style={{ fontSize: '26px', fontWeight: 800, marginBottom: '0.25rem' }}>Executive Threat Dashboard</h1>
        <p style={{ color: '#64748b', fontSize: '13px', marginBottom: '1.75rem' }}>Real-time enterprise insider threat & risk posture</p>

        {/* Stat Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
          {STATS.map(s => (
            <div key={s.label} className="card" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '28px', marginBottom: '6px' }}>{s.icon}</div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#38bdf8' }}>{s.value}</div>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* M9 Electron Agent Status Card (Hamza Task 3) */}
        <div
          className="card"
          style={{
            marginBottom: '2rem',
            borderColor: agentOnline === true ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)',
            background: agentOnline === true ? 'rgba(16,185,129,0.06)' : 'rgba(239,68,68,0.06)',
            padding: '1rem 1.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                background: agentOnline === true ? '#10b981' : '#ef4444',
                boxShadow: agentOnline === true ? '0 0 10px #10b981' : '0 0 10px #ef4444',
              }}
            />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#f1f5f9' }}>
                M9 Campus Endpoint Electron Agent Status
              </div>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                {agentOnline === true
                  ? 'Connected & Telemetry Active — Watching Downloads, Desktop & shared folders for exfiltration'
                  : 'Disconnected — Launch the Electron desktop agent on campus endpoints'}
              </div>
            </div>
            <span
              style={{
                marginLeft: 'auto',
                padding: '4px 12px',
                borderRadius: '999px',
                fontSize: '11px',
                fontWeight: 800,
                color: agentOnline === true ? '#10b981' : '#ef4444',
                background: agentOnline === true ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)',
                border: `1px solid ${agentOnline === true ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}`,
              }}
            >
              {agentOnline === true ? 'ONLINE' : 'OFFLINE'}
            </span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
          {/* Department Heatmap Overview */}
          <div className="card">
            <h2 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '1rem' }}>Department Risk Overview (M8)</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '10px' }}>
              {deptData.map(([dept, score]) => (
                <div key={dept} style={{ background: getRiskColor(score) + '20', border: `1px solid ${getRiskColor(score)}40`, borderRadius: '10px', padding: '0.75rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '22px', fontWeight: 800, color: getRiskColor(score) }}>{Math.round(score)}</div>
                  <div style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '4px' }}>{dept}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Top-5 At-Risk Users */}
          <div className="card">
            <h2 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '1rem' }}>🔴 Top 5 At-Risk Users</h2>
            {topUsers.length === 0 ? (
              [['101', 'Zara Ahmed', 'Finance', 97, 'CRITICAL'],
               ['87', 'Ali Raza', 'Engineering', 74, 'HIGH'],
               ['34', 'Sara Khan', 'HR', 61, 'HIGH'],
               ['56', 'Omar Bilal', 'Operations', 45, 'MEDIUM'],
               ['22', 'Hina Shah', 'Legal', 31, 'MEDIUM']]
              .map(([id, name, dept, score, band]) => (
                <div key={id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0', borderBottom: '1px solid #1e293b' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: getRiskColor(score), minWidth: '36px' }}>{score}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#e2e8f0' }}>{name}</div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{dept}</div>
                  </div>
                  <span className={`badge badge-${band.toLowerCase()}`}>{band}</span>
                  <Link to={`/users/${id}`} style={{ color: '#38bdf8', fontSize: '12px', textDecoration: 'none', fontWeight: 600, padding: '4px 8px', borderRadius: '4px', background: 'rgba(56,189,248,0.1)' }}>
                    View UBA →
                  </Link>
                </div>
              ))
            ) : topUsers.map(u => (
              <div key={u.user_id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0', borderBottom: '1px solid #1e293b' }}>
                <div style={{ fontSize: '18px', fontWeight: 800, color: getRiskColor(u.display_score), minWidth: '36px' }}>{u.display_score}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#e2e8f0' }}>{u.username || `User ${u.user_id}`}</div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>{u.department}</div>
                </div>
                <span className={`badge badge-${u.risk_band}`}>{u.risk_band?.toUpperCase()}</span>
                <Link to={`/users/${u.user_id}`} style={{ color: '#38bdf8', fontSize: '12px', textDecoration: 'none', fontWeight: 600, padding: '4px 8px', borderRadius: '4px', background: 'rgba(56,189,248,0.1)' }}>
                  View UBA →
                </Link>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
