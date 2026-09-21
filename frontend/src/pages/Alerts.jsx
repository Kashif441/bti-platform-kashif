import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const SEVERITY_CLASS = { CRITICAL:'badge-critical', HIGH:'badge-high', MEDIUM:'badge-medium', LOW:'badge-low' };

// AlertCard component with SHAP summary
function AlertCard({ alert, onAcknowledge }) {
  const [shap, setShap] = useState(null);

  // Fetch SHAP plain-language summary lazily
  useEffect(() => {
    if (alert.risk_score_id) {
      api.get(`/explain/${alert.risk_score_id}`)
        .then(r => setShap(r.data?.plain_language_summary))
        .catch(() => {});
    }
  }, [alert.risk_score_id]);

  return (
    <div className="card" style={{ borderColor: alert.risk_score>=75?'rgba(239,68,68,0.3)':'rgba(249,115,22,0.3)' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
        <div style={{ flex:1 }}>
          {/* Header row: severity badge + timestamp */}
          <div style={{ display:'flex', alignItems:'center', gap:'10px', marginBottom:'8px' }}>
            <span className={`badge ${SEVERITY_CLASS[alert.severity]||'badge-medium'}`}>{alert.severity}</span>
            <span style={{ fontSize:'12px', color:'#64748b' }}>
              Alert #{alert.id} · {new Date(alert.created_at).toLocaleString()}
            </span>
          </div>

          {/* Alert message */}
          <div style={{ fontSize:'14px', color:'#e2e8f0', fontWeight:500, marginBottom:'6px' }}>
            {alert.message || alert.description || 'Security alert triggered'}
          </div>

          {/* Risk score */}
          <div style={{ fontSize:'12px', color:'#94a3b8', marginBottom: shap ? '8px' : '0' }}>
            User: {alert.user_id || 'N/A'} · Risk Score:
            <span style={{ color:'#ef4444', fontWeight:700, marginLeft:'4px' }}>{alert.risk_score}</span>
          </div>

          {/* SHAP plain-language summary — patched from master plan */}
          {shap && (
            <div style={{ fontSize:'12px', color:'#94a3b8', background:'rgba(168,85,247,0.06)',
              border:'1px solid rgba(168,85,247,0.15)', borderRadius:'8px', padding:'8px 10px',
              fontStyle:'italic', lineHeight:1.5 }}>
              🤖 <strong style={{ color:'#a855f7', fontStyle:'normal' }}>SHAP:</strong> {shap}
            </div>
          )}
        </div>

        <button onClick={() => onAcknowledge(alert.id)} className="btn"
          style={{ marginLeft:'1rem', background:'rgba(16,185,129,0.15)', color:'#10b981',
            border:'1px solid rgba(16,185,129,0.3)', whiteSpace:'nowrap', fontSize:'12px', flexShrink:0 }}>
          ✓ Acknowledge
        </button>
      </div>
    </div>
  );
}

export default function Alerts() {
  const [alerts, setAlerts]   = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchAlerts = () => {
    api.get('/alerts').then(r => setAlerts(r.data)).catch(() => {}).finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 15000);
    return () => clearInterval(interval);
  }, []);

  const acknowledge = async (alertId) => {
    await api.post(`/alerts/${alertId}/acknowledge`);
    setAlerts(prev => prev.filter(a => a.id !== alertId));
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'26px', fontWeight:800 }}>🔔 Alert Inbox</h1>
            <p style={{ color:'#64748b', fontSize:'13px', marginTop:'4px' }}>
              Auto-refreshes every 15 seconds · {alerts.length} active alert{alerts.length!==1?'s':''}
            </p>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
            <div style={{ width:'8px', height:'8px', borderRadius:'50%', background:'#10b981',
              boxShadow:'0 0 8px #10b981' }} />
            <span style={{ fontSize:'12px', color:'#10b981' }}>Live</span>
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign:'center', color:'#64748b', padding:'3rem' }}>Loading alerts...</div>
        ) : alerts.length === 0 ? (
          <div style={{ textAlign:'center', color:'#334155', padding:'3rem',
            border:'2px dashed #1e293b', borderRadius:'12px', fontSize:'14px' }}>
            ✅ No active alerts — all clear.
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:'1rem' }}>
            {alerts.map(alert => (
              <AlertCard key={alert.id} alert={alert} onAcknowledge={acknowledge} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
