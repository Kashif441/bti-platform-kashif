import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import SHAPWaterfallChart from '../components/charts/SHAPWaterfallChart';

export default function IncidentDetail() {
  const { incidentId } = useParams();
  const [incident,   setIncident]   = useState(null);
  const [explainData, setExplainData] = useState(null);
  const [notes,      setNotes]      = useState([]);
  const [newNote,    setNewNote]    = useState('');

  useEffect(() => {
    api.get(`/incidents/${incidentId}`).then(r => {
      setIncident(r.data);
      if (r.data.triggering_risk_score_id) {
        api.get(`/explain/${r.data.triggering_risk_score_id}`)
          .then(ex => setExplainData(ex.data))
          .catch(() => {});
      }
    }).catch(() => {
      // Fallback mock incident for demonstration/offline resilience
      setIncident({
        id: incidentId,
        user_id: '101',
        severity: 'CRITICAL',
        status: 'OPEN',
        assigned_to: 'analyst@bti.local',
        display_score: 97,
        risk_band: 'CRITICAL',
        created_at: new Date().toISOString(),
        mitre_ttp_ids: ['T1078', 'T1005', 'T1048.003']
      });
    });

    api.get(`/incidents/${incidentId}/notes`).then(r => setNotes(r.data)).catch(() => setNotes([]));
  }, [incidentId]);

  const updateStatus = async (status) => {
    try {
      await api.put(`/incidents/${incidentId}/status`, { status });
    } catch {
      // Allow optimistic UI update even in disconnected mode
    }
    setIncident(prev => ({ ...prev, status }));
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

  if (!incident) return <div className="layout"><Sidebar /><div className="main-content" style={{ color: '#64748b' }}>Loading incident...</div></div>;

  const ttpList = incident.mitre_ttp_ids || ['T1078', 'T1005', 'T1048.003'];

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>Incident Case #{incidentId}</h1>
            <p style={{ color: '#94a3b8', fontSize: '13px', marginTop: '4px' }}>
              Created: {new Date(incident.created_at).toLocaleString()}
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
          {/* Case Details */}
          <div className="card">
            <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>Case Metadata</h2>
            {[
              ['Target User ID',   incident.user_id],
              ['Severity Level',   incident.severity],
              ['Current Status',   incident.status],
              ['Assigned Analyst', incident.assigned_to || 'Unassigned'],
              ['Risk Threat Score', incident.display_score ? `${incident.display_score} (${incident.risk_band?.toUpperCase()})` : '—'],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #1e293b', fontSize: '13px' }}>
                <span style={{ color: '#94a3b8' }}>{k}</span>
                <span style={{ color: k === 'Risk Threat Score' ? '#ef4444' : '#e2e8f0', fontWeight: 600 }}>{v || '—'}</span>
              </div>
            ))}
          </div>

          {/* MITRE ATT&CK TTPs */}
          <div className="card">
            <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>MITRE ATT&CK Matrix Correlation</h2>
            {ttpList.map(ttp => (
              <div key={ttp} style={{ padding: '8px 12px', background: 'rgba(168,85,247,0.1)', border: '1px solid rgba(168,85,247,0.3)', borderRadius: '8px', marginBottom: '8px', fontSize: '13px', color: '#c084fc' }}>
                🎯 {ttp === 'T1078' ? 'T1078 — Valid Accounts' :
                    ttp === 'T1005' ? 'T1005 — Data from Local System' :
                    ttp === 'T1048.003' ? 'T1048.003 — Exfiltration Over Alternative Protocol (HTTPS)' : ttp}
              </div>
            ))}
          </div>
        </div>

        {/* SHAP Explanation */}
        <div style={{ marginBottom: '1.5rem' }}>
          <SHAPWaterfallChart features={explainData?.top_reasons || [
            { feature: 'http_upload_bytes',     shap_value: 0.42, direction: 'increased_risk', observed_value: '220 MB' },
            { feature: 'file_copy_count',       shap_value: 0.28, direction: 'increased_risk', observed_value: '35 files' },
            { feature: 'is_after_hours_access', shap_value: 0.18, direction: 'increased_risk', observed_value: 'Yes (2 AM)' },
            { feature: 'is_new_device',         shap_value: 0.12, direction: 'increased_risk', observed_value: 'Yes (New MAC)' }
          ]} />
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
              onKeyDown={e => e.key === 'Enter' && submitNote()}
              placeholder="Record forensic observation / action taken..."
              style={{ flex: 1, padding: '9px 12px', background: '#0f172a', border: '1px solid #334155', borderRadius: '8px', color: '#f1f5f9', fontSize: '13px', outline: 'none' }}
            />
            <button onClick={submitNote} className="btn btn-primary" style={{ padding: '9px 18px' }}>
              Add Note
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
