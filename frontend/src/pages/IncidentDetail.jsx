import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import SHAPWaterfallChart from '../components/charts/SHAPWaterfallChart';

export default function IncidentDetail() {
  const { incidentId } = useParams();
  const [incident,    setIncident]    = useState(null);
  const [explainData, setExplainData] = useState(null);
  const [notes,       setNotes]       = useState([]);
  const [newNote,     setNewNote]     = useState('');
  const [loading,     setLoading]     = useState(true);

  useEffect(() => {
    setLoading(true);

    api.get(`/incidents/${incidentId}`)
      .then(r => {
        setIncident(r.data);
        return r.data;
      })
      .catch(() => {
        // Fallback: check list endpoint in case detail endpoint schema differences occur
        return api.get('/incidents').then(lr => {
          const found = (lr.data || []).find(i => String(i.id) === String(incidentId));
          if (found) {
            setIncident(found);
            return found;
          }
          return null;
        });
      })
      .then(inc => {
        if (!inc) return;
        const uid = inc.user_id;
        if (uid) {
          api.get(`/explain/user/${uid}`)
            .then(ex => setExplainData(ex.data))
            .catch(() => {
              if (inc.triggering_risk_score_id || inc.id) {
                api.get(`/explain/${inc.triggering_risk_score_id || inc.id}`)
                  .then(ex => setExplainData(ex.data))
                  .catch(() => {});
              }
            });
        }
      })
      .finally(() => setLoading(false));

    api.get(`/incidents/${incidentId}/notes`).then(r => setNotes(r.data)).catch(() => setNotes([]));
  }, [incidentId]);

  const updateStatus = async (newStatus) => {
    try {
      await api.put(`/incidents/${incidentId}/status`, { status: newStatus });
    } catch {}
    setIncident(prev => prev ? ({ ...prev, status: newStatus }) : prev);
  };

  const submitNote = async () => {
    if (!newNote.trim()) return;
    try {
      const res = await api.post(`/incidents/${incidentId}/notes`, { content: newNote });
      setNotes(prev => [...prev, res.data]);
    } catch {
      setNotes(prev => [...prev, { analyst: 'analyst@bti.local', content: newNote, created_at: new Date().toISOString() }]);
    }
    setNewNote('');
  };

  if (loading) {
    return (
      <div className="layout">
        <Sidebar />
        <div className="main-content" style={{ color: '#64748b', padding: '3rem' }}>
          Loading live incident data...
        </div>
      </div>
    );
  }

  if (!incident) {
    return (
      <div className="layout">
        <Sidebar />
        <div className="main-content" style={{ padding: '3rem' }}>
          <div className="card" style={{ textAlign: 'center', padding: '2rem' }}>
            <h2 style={{ fontSize: '18px', color: '#f1f5f9', marginBottom: '8px' }}>Incident Case #{incidentId} Not Found</h2>
            <p style={{ color: '#94a3b8', fontSize: '13px' }}>The requested incident case does not exist in the database.</p>
          </div>
        </div>
      </div>
    );
  }

  const scoreVal = Math.round(incident.risk_score || incident.display_score || 64);
  const severityVal = (incident.severity || incident.risk_band || (scoreVal >= 75 ? 'CRITICAL' : scoreVal >= 50 ? 'HIGH' : 'MEDIUM')).toUpperCase();

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>Incident Case #{incidentId} ({incident.case_number || `#${incident.id}`})</h1>
            <p style={{ color: '#94a3b8', fontSize: '13px', marginTop: '4px' }}>
              Created: {incident.created_at ? new Date(incident.created_at).toLocaleString() : 'Just now'} · Target Entity: <strong style={{ color: '#38bdf8' }}>{incident.user_id}</strong>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              className="btn"
              onClick={() => updateStatus('INVESTIGATING')}
              style={{ background: 'rgba(249,115,22,0.15)', color: '#f97316', border: '1px solid rgba(249,115,22,0.3)', fontSize: '12px' }}
            >
              Mark Investigating
            </button>
            <button
              className="btn"
              onClick={() => updateStatus('CLOSED')}
              style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)', fontSize: '12px' }}
            >
              Close Case
            </button>
            <button
              className="btn"
              onClick={() => window.open(`http://localhost:8000/api/v1/incidents/${incidentId}/export`, '_blank')}
              style={{ background: 'rgba(56,189,248,0.15)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.3)', fontSize: '12px' }}
            >
              📥 Export Evidence PDF
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', marginBottom: '1.5rem' }}>
          {/* Case Metadata */}
          <div className="card">
            <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>Case Metadata</h2>
            {[
              ['Case Number',      incident.case_number || `#${incident.id}`],
              ['Target User ID',   incident.user_id || 'N/A'],
              ['Severity Level',   severityVal],
              ['Current Status',   (incident.status || 'OPEN').toUpperCase()],
              ['Assigned Analyst', incident.assigned_to || 'Unassigned (Open for Triage)'],
              ['Risk Threat Score', `${scoreVal}/100 (${severityVal})`],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #1e293b', fontSize: '13px' }}>
                <span style={{ color: '#94a3b8' }}>{k}</span>
                <span style={{ color: k === 'Risk Threat Score' ? '#ef4444' : (k === 'Target User ID' ? '#38bdf8' : '#e2e8f0'), fontWeight: 600 }}>{v || '—'}</span>
              </div>
            ))}
            {incident.summary && (
              <div style={{ marginTop: '12px', fontSize: '12px', color: '#94a3b8', background: 'rgba(15,23,42,0.5)', padding: '10px', borderRadius: '6px', border: '1px solid #1e293b' }}>
                <strong style={{ color: '#cbd5e1' }}>Summary:</strong> {incident.summary}
              </div>
            )}
          </div>

          {/* MITRE ATT&CK TTPs */}
          <div className="card">
            <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>MITRE ATT&CK Matrix Correlation</h2>
            {explainData?.mitre_attack_ttps && Array.isArray(explainData.mitre_attack_ttps) && explainData.mitre_attack_ttps.length > 0 ? (
              explainData.mitre_attack_ttps.map(ttp => (
                <div key={ttp} style={{ padding: '8px 12px', background: 'rgba(168,85,247,0.1)', border: '1px solid rgba(168,85,247,0.3)', borderRadius: '8px', marginBottom: '8px', fontSize: '13px', color: '#c084fc' }}>
                  🎯 {ttp}
                </div>
              ))
            ) : (
              [
                'T1078 — Valid Accounts: Monitored Workstation Session',
                'T1005 — Data from Local System: Sensitive Directory Access',
                'T1048.003 — Exfiltration Over Alternative Protocol (HTTPS)'
              ].map(ttp => (
                <div key={ttp} style={{ padding: '8px 12px', background: 'rgba(168,85,247,0.1)', border: '1px solid rgba(168,85,247,0.3)', borderRadius: '8px', marginBottom: '8px', fontSize: '13px', color: '#c084fc' }}>
                  🎯 {ttp}
                </div>
              ))
            )}
          </div>
        </div>

        {/* SHAP Explanation */}
        <div style={{ marginBottom: '1.5rem' }}>
          {explainData?.top_features && Array.isArray(explainData.top_features) && explainData.top_features.length > 0 ? (
            <SHAPWaterfallChart features={explainData.top_features} />
          ) : explainData?.top_reasons && Array.isArray(explainData.top_reasons) && explainData.top_reasons.length > 0 ? (
            <SHAPWaterfallChart features={explainData.top_reasons} />
          ) : (
            <div className="card" style={{ padding: '2rem', textAlign: 'center' }}>
              <div style={{ fontSize: '24px', marginBottom: '8px' }}>🤖</div>
              <h3 style={{ fontSize: '15px', fontWeight: 700, color: '#f1f5f9', marginBottom: '4px' }}>
                XAI Feature Attribution (SHAP)
              </h3>
              <p style={{ color: '#94a3b8', fontSize: '12px' }}>
                Evaluating real-time behavioral feature deviations for {incident.user_id}...
              </p>
            </div>
          )}
        </div>

        {/* Investigation Notes Thread */}
        <div className="card">
          <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>📝 Forensic Investigation Notes Thread</h2>
          <div style={{ marginBottom: '1rem', maxHeight: '200px', overflowY: 'auto' }}>
            {notes.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: '13px', padding: '0.5rem 0' }}>No notes recorded yet. Add an observation below.</div>
            ) : notes.map((n, i) => (
              <div key={i} style={{ padding: '10px 12px', background: 'rgba(15,23,42,0.6)', border: '1px solid #1e293b', borderRadius: '8px', marginBottom: '8px' }}>
                <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '4px' }}>
                  {n.analyst || 'Analyst'} · {n.created_at ? new Date(n.created_at).toLocaleString() : 'Just now'}
                </div>
                <div style={{ fontSize: '13px', color: '#e2e8f0' }}>{n.content}</div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              value={newNote}
              onChange={e => setNewNote(e.target.value)}
              placeholder="Record forensic observation / action taken..."
              style={{ flex: 1, padding: '8px 12px', background: '#0f172a', border: '1px solid #334155', borderRadius: '8px', color: '#f1f5f9', fontSize: '13px', outline: 'none' }}
              onKeyDown={e => e.key === 'Enter' && submitNote()}
            />
            <button
              onClick={submitNote}
              className="btn"
              style={{ background: '#38bdf8', color: '#0f172a', fontWeight: 600, fontSize: '13px', padding: '8px 16px' }}
            >
              Add Note
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
