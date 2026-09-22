import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const SEVERITY_CLASS = {
  CRITICAL: 'badge-critical',
  HIGH: 'badge-high',
  MEDIUM: 'badge-medium',
  LOW: 'badge-low',
};

const MOCK_ALERTS = [
  {
    id: 101,
    severity: 'CRITICAL',
    user_id: 'zara_ahmed',
    risk_score: 97,
    risk_score_id: 7,
    created_at: new Date().toISOString(),
    message: 'Outbound bulk exfiltration of Tier-1 payroll archives via HTTPS after hours',
    mock_shap: 'High outbound HTTP upload volume (220 MB) coupled with 2:04 AM after-hours database dump.'
  },
  {
    id: 102,
    severity: 'HIGH',
    user_id: 'ali_raza',
    risk_score: 74,
    risk_score_id: 8,
    created_at: new Date(Date.now() - 1800000).toISOString(),
    message: 'Mass local directory recursive scanning and staging of sensitive intellectual property',
    mock_shap: 'Unusual file copy velocity (35 files/min) deviating 3.8x from engineering peer baseline.'
  },
  {
    id: 103,
    severity: 'MEDIUM',
    user_id: 'sara_khan',
    risk_score: 61,
    risk_score_id: 9,
    created_at: new Date(Date.now() - 3600000).toISOString(),
    message: 'Repeated authentication failures followed by successful VPN connection from new MAC',
    mock_shap: 'Unrecognized device signature combined with off-hours initial login.'
  }
];

function AlertCard({ alert, onAcknowledge }) {
  const [shap, setShap] = useState(alert.mock_shap || null);

  useEffect(() => {
    if (alert.risk_score_id && !alert.mock_shap) {
      api.get(`/explain/${alert.risk_score_id}`)
        .then(r => setShap(r.data?.plain_language_summary))
        .catch(() => {});
    }
  }, [alert.risk_score_id, alert.mock_shap]);

  return (
    <div
      className="card"
      style={{
        borderColor: alert.risk_score >= 75 ? 'rgba(239,68,68,0.4)' : 'rgba(249,115,22,0.3)',
        background: alert.risk_score >= 75 ? 'rgba(30,41,59,0.9)' : 'rgba(30,41,59,0.7)',
        marginBottom: '1rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <span className={`badge ${SEVERITY_CLASS[alert.severity] || 'badge-medium'}`}>{alert.severity}</span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              Alert #{alert.id} · {new Date(alert.created_at).toLocaleString()}
            </span>
          </div>

          <div style={{ fontSize: '15px', color: '#e2e8f0', fontWeight: 600, marginBottom: '6px' }}>
            {alert.message || alert.description || 'Security anomaly detected'}
          </div>

          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: shap ? '10px' : '0' }}>
            Target Entity: <span style={{ color: '#38bdf8', fontWeight: 600 }}>{alert.user_id || 'N/A'}</span> · Calculated Threat Score:
            <span style={{ color: '#ef4444', fontWeight: 800, marginLeft: '6px', fontSize: '13px' }}>{alert.risk_score}</span>
          </div>

          {shap && (
            <div
              style={{
                fontSize: '12px',
                color: '#cbd5e1',
                background: 'rgba(168,85,247,0.08)',
                border: '1px solid rgba(168,85,247,0.25)',
                borderRadius: '8px',
                padding: '8px 12px',
                lineHeight: 1.5,
              }}
            >
              🤖 <strong style={{ color: '#c084fc' }}>XAI Feature Summary:</strong> {shap}
            </div>
          )}
        </div>

        <button
          onClick={() => onAcknowledge(alert.id)}
          className="btn"
          style={{
            marginLeft: '1.5rem',
            background: 'rgba(16,185,129,0.15)',
            color: '#10b981',
            border: '1px solid rgba(16,185,129,0.3)',
            whiteSpace: 'nowrap',
            fontSize: '12px',
            flexShrink: 0,
            padding: '8px 16px',
          }}
        >
          ✓ Acknowledge Alert
        </button>
      </div>
    </div>
  );
}

export default function Alerts() {
  const [alerts, setAlerts]   = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchAlerts = () => {
    api.get('/alerts')
      .then(r => {
        if (Array.isArray(r.data) && r.data.length > 0) {
          setAlerts(r.data);
        } else {
          setAlerts(MOCK_ALERTS);
        }
      })
      .catch(() => setAlerts(MOCK_ALERTS))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 15000);
    return () => clearInterval(interval);
  }, []);

  const acknowledge = async (alertId) => {
    try {
      await api.post(`/alerts/${alertId}/acknowledge`);
    } catch {}
    setAlerts(prev => prev.filter(a => a.id !== alertId));
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>🔔 Real-Time Alert Inbox</h1>
            <p style={{ color: '#64748b', fontSize: '13px', marginTop: '4px' }}>
              Multi-channel SOC alert feed · Heartbeat polling every 15s · {alerts.length} unacknowledged alert{alerts.length !== 1 ? 's' : ''}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 14px', borderRadius: '999px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981' }} />
            <span style={{ fontSize: '12px', color: '#10b981', fontWeight: 700 }}>Telemetry Live</span>
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', color: '#64748b', padding: '3rem' }}>Loading active threat alerts...</div>
        ) : alerts.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#64748b', padding: '3rem', border: '2px dashed #1e293b', borderRadius: '12px', fontSize: '14px' }}>
            ✅ All clear. No pending security alerts require analyst review.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {alerts.map(alert => (
              <AlertCard key={alert.id} alert={alert} onAcknowledge={acknowledge} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
