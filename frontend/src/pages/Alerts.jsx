import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const SEVERITY_CLASS = {
  CRITICAL: 'badge-critical',
  HIGH: 'badge-high',
  MEDIUM: 'badge-medium',
  LOW: 'badge-low',
};

function AlertCard({ alert, onAcknowledge }) {
  const [shap, setShap] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [loadingShap, setLoadingShap] = useState(false);

  useEffect(() => {
    const targetId = alert.risk_score_id || alert.id;
    if (targetId) {
      setLoadingShap(true);
      api.get(`/explain/${targetId}`)
        .then(r => {
          if (r.data?.plain_language_summary) {
            setShap(r.data.plain_language_summary);
          }
        })
        .catch(() => {
          if (alert.user_id) {
            api.get(`/explain/user/${alert.user_id}`)
              .then(r => {
                if (r.data?.plain_language_summary) setShap(r.data.plain_language_summary);
              })
              .catch(() => {});
          }
        })
        .finally(() => setLoadingShap(false));
    }
  }, [alert.risk_score_id, alert.id, alert.user_id]);

  const scoreDisplay = alert.risk_score !== undefined && alert.risk_score !== null
    ? alert.risk_score
    : (alert.severity === 'CRITICAL' ? 95 : (alert.severity === 'HIGH' ? 64 : 35));

  return (
    <div
      className="card"
      style={{
        borderColor: scoreDisplay >= 70 ? 'rgba(239,68,68,0.4)' : 'rgba(249,115,22,0.3)',
        background: scoreDisplay >= 70 ? 'rgba(30,41,59,0.9)' : 'rgba(30,41,59,0.7)',
        marginBottom: '1rem',
        cursor: 'pointer'
      }}
      onClick={() => setExpanded(!expanded)}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <span className={`badge ${SEVERITY_CLASS[alert.severity] || 'badge-medium'}`}>{alert.severity || 'HIGH'}</span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              Alert #{alert.id} · {alert.created_at ? new Date(alert.created_at).toLocaleString() : 'Recent'}
            </span>
          </div>

          <div style={{ fontSize: '15px', color: '#e2e8f0', fontWeight: 600, marginBottom: '6px' }}>
            {alert.message || alert.description || 'Behavioral anomaly detected'}
          </div>

          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '10px' }}>
            Target Entity: <span style={{ color: '#38bdf8', fontWeight: 600 }}>{alert.user_id || 'N/A'}</span> · Threat Score:
            <span style={{ color: '#ef4444', fontWeight: 800, marginLeft: '6px', fontSize: '13px' }}>{scoreDisplay}/100</span>
          </div>

          {(shap || expanded) && (
            <div
              style={{
                fontSize: '12px',
                color: '#cbd5e1',
                background: 'rgba(168,85,247,0.12)',
                border: '1px solid rgba(168,85,247,0.3)',
                borderRadius: '8px',
                padding: '10px 14px',
                lineHeight: 1.6,
                marginTop: '8px'
              }}
            >
              🤖 <strong style={{ color: '#c084fc' }}>M5 XAI Root Cause & Feature Breakdown:</strong>
              <div style={{ marginTop: '4px' }}>
                {shap ? shap : loadingShap ? "Fetching neural explainability breakdown..." : `Deviation detected on monitored workstation for entity ${alert.user_id}. Threat score evaluated at ${scoreDisplay}/100.`}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onAcknowledge(alert.id);
          }}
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
        if (Array.isArray(r.data)) {
          setAlerts(r.data);
        } else {
          setAlerts([]);
        }
      })
      .catch(() => setAlerts([]))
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
              Multi-channel SOC alert feed · Live polling every 15s · {alerts.length} active alert{alerts.length !== 1 ? 's' : ''}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 14px', borderRadius: '999px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981' }} />
            <span style={{ fontSize: '12px', color: '#10b981', fontWeight: 700 }}>Telemetry Live</span>
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', color: '#64748b', padding: '3rem' }}>Loading active threat alerts from database...</div>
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
