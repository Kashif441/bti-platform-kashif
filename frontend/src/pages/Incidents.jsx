import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const STATUS_CLASS = {
  OPEN: 'badge-critical',
  INVESTIGATING: 'badge-high',
  CLOSED: 'badge-low',
};

const MOCK_INCIDENTS = [
  { id: 1, user_id: 'zara_ahmed', severity: 'CRITICAL', status: 'OPEN', created_at: new Date().toISOString() },
  { id: 2, user_id: 'ali_raza', severity: 'HIGH', status: 'INVESTIGATING', created_at: new Date(Date.now() - 3600000).toISOString() },
  { id: 3, user_id: 'sara_khan', severity: 'MEDIUM', status: 'CLOSED', created_at: new Date(Date.now() - 7200000).toISOString() }
];

export default function Incidents() {
  const [incidents, setIncidents] = useState([]);
  const [filter, setFilter]       = useState('ALL');

  useEffect(() => {
    api.get('/incidents')
      .then(r => {
        if (Array.isArray(r.data) && r.data.length > 0) {
          setIncidents(r.data);
        } else {
          setIncidents(MOCK_INCIDENTS);
        }
      })
      .catch(() => setIncidents(MOCK_INCIDENTS));
  }, []);

  const filtered = filter === 'ALL' ? incidents : incidents.filter(i => (i.status || '').toUpperCase() === filter);

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <h1 style={{ fontSize: '26px', fontWeight: 800, marginBottom: '1rem' }}>Incident Cases Triage Queue</h1>
        <div style={{ display: 'flex', gap: '8px', marginBottom: '1.5rem' }}>
          {['ALL', 'OPEN', 'INVESTIGATING', 'CLOSED'].map(s => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className="btn"
              style={{
                background: filter === s ? '#38bdf8' : 'transparent',
                color: filter === s ? '#0f172a' : '#94a3b8',
                border: '1px solid #334155',
                fontSize: '12px',
                padding: '6px 14px',
              }}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: '#1e293b' }}>
                {['Case #', 'Target Entity / User', 'Severity', 'Status', 'Timestamp', ''].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', color: '#64748b', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((inc, i) => (
                <tr key={inc.id} style={{ borderTop: '1px solid #1e293b', background: i % 2 === 0 ? 'transparent' : 'rgba(30,41,59,0.3)' }}>
                  <td style={{ padding: '12px 16px', color: '#38bdf8', fontWeight: 600 }}>#{inc.id}</td>
                  <td style={{ padding: '12px 16px', color: '#e2e8f0' }}>{inc.user_id || 'N/A'}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <span className={`badge badge-${(inc.severity || 'medium').toLowerCase()}`}>{inc.severity || 'MEDIUM'}</span>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span className={`badge ${STATUS_CLASS[inc.status] || 'badge-medium'}`}>{inc.status}</span>
                  </td>
                  <td style={{ padding: '12px 16px', color: '#64748b', fontSize: '12px' }}>
                    {new Date(inc.created_at).toLocaleString()}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <Link to={`/incidents/${inc.id}`} style={{ color: '#38bdf8', textDecoration: 'none', fontWeight: 600 }}>
                      View Case →
                    </Link>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                    No incident cases found under this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
