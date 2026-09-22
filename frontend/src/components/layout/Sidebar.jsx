import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import api from '../../api/client';

const NAV = [
  { path: '/dashboard', label: '📊 Dashboard' },
  { path: '/incidents', label: '🚨 Incidents' },
  { path: '/alerts',    label: '🔔 Alerts' },
  { path: '/users/101', label: '👤 Users (UBA)' },
  { path: '/hunt',      label: '🔍 Threat Hunt' },
  { path: '/heatmap',   label: '🗺️ Heatmap' },
  { path: '/assets',    label: '🏛️ Assets' },
  { path: '/audit',     label: '📋 Audit Log' },
  { path: '/storage',   label: '🗄️ Storage Vault' },
];

export default function Sidebar() {
  const [alertCount, setAlertCount] = useState(3);

  useEffect(() => {
    const fetchAlerts = () => {
      api.get('/alerts')
        .then(r => {
          if (Array.isArray(r.data)) {
            setAlertCount(r.data.length);
          }
        })
        .catch(() => {});
    };

    fetchAlerts();
    const interval = setInterval(fetchAlerts, 15000);
    return () => clearInterval(interval);
  }, []);

  const handleSignOut = () => {
    localStorage.removeItem('bti_token');
    window.location.href = '/login';
  };

  return (
    <aside style={{ width: 'var(--sidebar-width)', background: '#1e293b', borderRight: '1px solid #334155', position: 'fixed', top: 0, left: 0, height: '100vh', display: 'flex', flexDirection: 'column', padding: '1.5rem 0', zIndex: 100 }}>
      <div style={{ padding: '0 1.5rem 1.5rem', borderBottom: '1px solid #334155' }}>
        <div style={{ fontSize: '18px', fontWeight: 800, color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>🛡️</span> BTI Platform
        </div>
        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>Behavioral Threat Intelligence</div>
      </div>

      <nav style={{ flex: 1, padding: '1rem 0', overflowY: 'auto' }}>
        {NAV.map(n => (
          <NavLink
            key={n.path}
            to={n.path}
            style={({ isActive }) => ({
              display: 'block',
              padding: '10px 1.5rem',
              fontSize: '13px',
              fontWeight: 500,
              color: isActive ? '#38bdf8' : '#94a3b8',
              textDecoration: 'none',
              background: isActive ? 'rgba(56,189,248,0.08)' : 'transparent',
              borderLeft: isActive ? '3px solid #38bdf8' : '3px solid transparent',
              transition: 'all 0.15s',
            })}
          >
            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              {n.label}
              {n.path === '/alerts' && alertCount > 0 && (
                <span style={{ background: '#ef4444', color: '#fff', fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', minWidth: '18px', textAlign: 'center' }}>
                  {alertCount}
                </span>
              )}
            </span>
          </NavLink>
        ))}
      </nav>

      <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid #334155' }}>
        <button
          onClick={handleSignOut}
          className="btn"
          style={{ width: '100%', background: 'transparent', color: '#94a3b8', border: '1px solid #334155', fontSize: '12px' }}
        >
          Sign Out
        </button>
      </div>
    </aside>
  );
}
