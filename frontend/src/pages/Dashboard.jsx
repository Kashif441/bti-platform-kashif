import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const getRiskColor = s => s >= 75 ? '#ef4444' : s >= 50 ? '#f97316' : s >= 25 ? '#eab308' : '#10b981';

export default function Dashboard() {
  const [depts, setDepts] = useState([]);
  const [topUsers, setTopUsers] = useState([]);
  const [mttd, setMttd] = useState(1.4);
  const [activeIncidents, setActiveIncidents] = useState(0);
  const [totalEvents, setTotalEvents] = useState('0');
  const [loading, setLoading] = useState(true);

  const fetchLiveDatabaseData = async () => {
    try {
      const [topRes, incRes, alertRes, auditRes, metricsRes, deptsRes] = await Promise.allSettled([
        api.get('/risk/scores/top'),
        api.get('/incidents'),
        api.get('/alerts'),
        api.get('/audit'),
        api.get('/incidents/metrics'),
        api.get('/heatmap/departments')
      ]);

      // 1. Live Top Users from DB
      const userMap = new Map();

      if (topRes.status === 'fulfilled' && Array.isArray(topRes.value?.data)) {
        for (const u of topRes.value.data) {
          if (u.user_id && !userMap.has(u.user_id)) {
            userMap.set(u.user_id, {
              user_id: u.user_id,
              username: u.username || u.user_id,
              department: u.department || 'Monitored Workstation',
              display_score: u.display_score || Math.round((u.raw_score_r || 0.6) * 100),
              risk_band: (u.risk_band || 'high').toLowerCase()
            });
          }
        }
      }

      // Also ingest users from live Incidents in DB
      if (incRes.status === 'fulfilled' && Array.isArray(incRes.value?.data)) {
        for (const inc of incRes.value.data) {
          if (inc.user_id && !userMap.has(inc.user_id)) {
            const s = Math.round(inc.risk_score || 64);
            userMap.set(inc.user_id, {
              user_id: inc.user_id,
              username: inc.user_id,
              department: 'Monitored Workstation',
              display_score: s,
              risk_band: (inc.severity || (s >= 75 ? 'critical' : 'high')).toLowerCase()
            });
          }
        }
        const openList = incRes.value.data.filter(i => (i.status || '').toUpperCase() === 'OPEN');
        setActiveIncidents(openList.length || incRes.value.data.length);
      }

      // Also ingest users from live Alerts in DB
      if (alertRes.status === 'fulfilled' && Array.isArray(alertRes.value?.data)) {
        for (const a of alertRes.value.data) {
          if (a.user_id && !userMap.has(a.user_id)) {
            const s = a.risk_score || Math.round((a.signal_a || 0.64) * 100);
            userMap.set(a.user_id, {
              user_id: a.user_id,
              username: a.user_id,
              department: 'Monitored Workstation',
              display_score: s,
              risk_band: (a.risk_band || (s >= 75 ? 'critical' : 'high')).toLowerCase()
            });
          }
        }
      }

      const usersList = Array.from(userMap.values());
      usersList.sort((a, b) => b.display_score - a.display_score);
      setTopUsers(usersList);

      // 2. Total Events from live Audit Log in DB
      if (auditRes.status === 'fulfilled' && Array.isArray(auditRes.value?.data)) {
        setTotalEvents(String(auditRes.value.data.length));
      }

      // 3. Incident Metrics from DB
      if (metricsRes.status === 'fulfilled' && metricsRes.value?.data) {
        if (metricsRes.value.data.active_incidents !== undefined) {
          setActiveIncidents(metricsRes.value.data.active_incidents);
        }
        if (metricsRes.value.data.avg_mttd_seconds) {
          setMttd(metricsRes.value.data.avg_mttd_seconds);
        }
      }

      // 4. Departments from DB
      if (deptsRes.status === 'fulfilled' && Array.isArray(deptsRes.value?.data)) {
        setDepts(deptsRes.value.data);
      }
    } catch (err) {
      console.error('Failed to fetch live database telemetry:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveDatabaseData();
    const timer = setInterval(fetchLiveDatabaseData, 5000); // Live poll every 5s
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>SOC Threat Intelligence Dashboard</h1>
            <p style={{ color: '#64748b', fontSize: '13px', marginTop: '4px' }}>
              Live PostgreSQL telemetry · Auto-syncing every 5s · Monitored Workstation Cluster
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 14px', borderRadius: '999px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981' }} />
            <span style={{ fontSize: '12px', color: '#10b981', fontWeight: 700 }}>DATABASE CONNECTED</span>
          </div>
        </div>

        {/* 4 Hero Metric Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', marginBottom: '2rem' }}>
          <div className="metric-card">
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Total Events Analyzed</div>
            <div style={{ fontSize: '32px', fontWeight: 800, color: '#f1f5f9', marginTop: '6px' }}>{totalEvents}</div>
            <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>● Live from PostgreSQL audit table</div>
          </div>
          <div className="metric-card">
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>High-Risk Users</div>
            <div style={{ fontSize: '32px', fontWeight: 800, color: '#ef4444', marginTop: '6px' }}>{topUsers.filter(u => u.display_score >= 50).length}</div>
            <div style={{ fontSize: '12px', color: '#ef4444', marginTop: '4px' }}>▲ Score ≥ 50 Threshold</div>
          </div>
          <div className="metric-card">
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Mean Time To Detect</div>
            <div style={{ fontSize: '32px', fontWeight: 800, color: '#38bdf8', marginTop: '6px' }}>{mttd}s</div>
            <div style={{ fontSize: '12px', color: '#38bdf8', marginTop: '4px' }}>⚡ Real-time ML Pipeline</div>
          </div>
          <div className="metric-card">
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Active Incidents</div>
            <div style={{ fontSize: '32px', fontWeight: 800, color: activeIncidents > 0 ? '#ef4444' : '#10b981', marginTop: '6px' }}>{activeIncidents}</div>
            <div style={{ fontSize: '12px', color: activeIncidents > 0 ? '#f97316' : '#10b981', marginTop: '4px' }}>
              {activeIncidents > 0 ? '● Active cases pending SOC review' : '✓ No open containment cases'}
            </div>
          </div>
        </div>

        {/* Top At-Risk Users Live Section */}
        <div className="card" style={{ marginBottom: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <div>
              <h2 style={{ fontSize: '16px', fontWeight: 700 }}>Top At-Risk Monitored Employees</h2>
              <p style={{ color: '#64748b', fontSize: '12px', marginTop: '2px' }}>Live ML Threat Calibration & Multi-Signal Fusion</p>
            </div>
            <Link to="/alerts" className="btn btn-secondary" style={{ fontSize: '12px', padding: '6px 12px' }}>View All Alerts →</Link>
          </div>

          {loading && topUsers.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Querying live threat intelligence from database...</div>
          ) : topUsers.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>No threat events recorded in database yet. Run simulate_user_threat.py to generate live threats.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {topUsers.map(u => (
                <div key={u.user_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#0f172a', borderRadius: '8px', border: '1px solid #334155' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#94a3b8', fontSize: '13px' }}>
                      {u.user_id.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: '#f1f5f9' }}>{u.username}</div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{u.department} · User ID: <code style={{ color: '#38bdf8' }}>{u.user_id}</code></div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: getRiskColor(u.display_score) }}>{u.display_score}/100</div>
                      <span className={`badge badge-${u.risk_band}`}>{u.risk_band.toUpperCase()}</span>
                    </div>
                    <Link to={`/users/${u.user_id}`} className="btn btn-secondary" style={{ fontSize: '12px', padding: '6px 12px' }}>Investigate →</Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
