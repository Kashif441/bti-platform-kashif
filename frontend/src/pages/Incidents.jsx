import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const STATUS_CLASS = {
  OPEN: 'badge-critical',
  INVESTIGATING: 'badge-high',
  CLOSED: 'badge-low',
};

export default function Incidents() {
  const [incidents, setIncidents] = useState([]);
  const [filter, setFilter]       = useState('ALL');
  const [loading, setLoading]     = useState(true);

  useEffect(() => {
    api.get('/incidents')
      .then(r => {
        if (Array.isArray(r.data)) {
          setIncidents(r.data);
        } else {
          setIncidents([]);
        }
      })
      .catch(() => setIncidents([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = filter === 'ALL'
    ? incidents
    : incidents.filter(i => (i.status || '').toUpperCase() === filter);

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ marginBottom: '2rem' }}>
          <h1 style={{ fontSize: '26px', fontWeight: 800, marginBottom: '0.25rem' }}>
            Incident Cases & Investigation Sandbox
          </h1>
          <p style={{ color: '#94a3b8', fontSize: '13px' }}>
            Security Operations Center (SOC) active containment queue and threat tracking
          </p>
        </div>

        {/* Filter Pills */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '1.5rem' }}>
          {['ALL', 'OPEN', 'INVESTIGATING', 'CLOSED'].map(s => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className="btn"
              style={{
                background: filter === s ? '#38bdf8' : '#1e293b',
                color: filter === s ? '#0f172a' : '#94a3b8',
                border: '1px solid #334155',
                fontSize: '12px',
                padding: '6px 16px',
                fontWeight: 600
              }}
            >
              {s}
            </button>
          ))}
        </div>

        {/* Incidents Table */}
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: '#1e293b', borderBottom: '1px solid #334155' }}>
                {['Case #', 'Target User', 'Severity', 'Lifecycle Status', 'Detected At', 'Action'].map(h => (
                  <th
                    key={h}
                    style={{
                      padding: '14px 18px',
                      textAlign: 'left',
                      color: '#94a3b8',
                      fontWeight: 600,
                      fontSize: '11px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em'
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((inc, i) => (
                <tr
                  key={inc.id}
                  style={{
                    borderTop: '1px solid #1e293b',
                    background: i % 2 === 0 ? 'transparent' : 'rgba(30, 41, 59, 0.35)'
                  }}
                >
                  <td style={{ padding: '14px 18px', color: '#38bdf8', fontWeight: 700 }}>
                    {inc.case_number || `#${inc.id}`}
                  </td>
                  <td style={{ padding: '14px 18px', color: '#f1f5f9', fontWeight: 600 }}>
                    {inc.user_id || 'N/A'}
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <span className={`badge badge-${(inc.severity || 'medium').toLowerCase()}`}>
                      {inc.severity || 'MEDIUM'}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <span className={`badge ${STATUS_CLASS[(inc.status || '').toUpperCase()] || 'badge-medium'}`}>
                      {inc.status || 'OPEN'}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px', color: '#94a3b8', fontSize: '12px' }}>
                    {inc.created_at ? new Date(inc.created_at).toLocaleString() : 'Just now'}
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <Link
                      to={`/incidents/${inc.id}`}
                      style={{ color: '#38bdf8', textDecoration: 'none', fontWeight: 600 }}
                    >
                      Investigate →
                    </Link>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
                    No incident cases matching filter.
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
