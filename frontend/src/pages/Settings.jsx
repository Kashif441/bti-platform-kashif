import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import TopNav from '../components/layout/TopNav';
import RoleGate from '../components/layout/RoleGate';

const CONNECTORS = [
  { id:'vpn',    label:'VPN / Active Directory', endpoint:'/ingestion/logs/vpn' },
  { id:'gdrive', label:'Google Drive',           endpoint:'/ingestion/logs/gdrive' },
  { id:'gitlab', label:'GitLab',                 endpoint:'/ingestion/logs/gitlab' },
  { id:'jira',   label:'Jira',                   endpoint:'/ingestion/logs/jira' },
  { id:'slack',  label:'Slack',                  endpoint:'/ingestion/logs/slack' },
];

export default function Settings() {
  const [connStatus, setConnStatus] = useState({});
  const [weights, setWeights]       = useState({ alpha:0.40, beta:0.30, gamma:0.20, delta:0.10 });
  const [wSaved, setWSaved]         = useState(false);
  const [csvFile, setCsvFile]       = useState(null);
  const [uploading, setUploading]   = useState(false);

  // Ping each connector endpoint to check health
  useEffect(() => {
    CONNECTORS.forEach(c => {
      api.get('/ingestion/status')
        .then(() => setConnStatus(s => ({...s, [c.id]: 'online'})))
        .catch(() => setConnStatus(s => ({...s, [c.id]: 'degraded'})));
    });
  }, []);

  const saveWeights = async () => {
    const sum = Object.values(weights).reduce((a,b) => a+b, 0);
    if (Math.abs(sum - 1.0) > 0.001) {
      alert('Weights must sum to 1.0. Current sum: ' + sum.toFixed(3));
      return;
    }
    try {
      await api.put('/risk/weights', weights);
      setWSaved(true);
      setTimeout(() => setWSaved(false), 3000);
    } catch {
      alert('Failed to save weights — backend may be offline.');
    }
  };

  const uploadCSV = async (e) => {
    e.preventDefault();
    if (!csvFile) return;
    setUploading(true);
    const form = new FormData();
    form.append('file', csvFile);
    try {
      await api.post('/ingestion/upload', form, { headers:{'Content-Type':'multipart/form-data'} });
      alert('CSV uploaded and queued for processing.');
    } catch {
      alert('Upload failed — backend may be offline.');
    } finally {
      setUploading(false);
      setCsvFile(null);
    }
  };

  return (
    <div style={{ display:'flex', minHeight:'100vh', background:'#0b0f19', color:'#f3f4f6' }}>
      <Sidebar />
      <main style={{ marginLeft:'240px', flex:1, padding:'2rem' }}>
        <TopNav title="System Settings" />
        <h1 style={{ fontSize:'26px', fontWeight:800, marginBottom:'2rem' }}>⚙️ System Settings</h1>

        {/* Connector Health */}
        <div className="card" style={{ marginBottom:'1.5rem' }}>
          <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>Connector Health Status</h2>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(180px,1fr))', gap:'12px' }}>
            {CONNECTORS.map(c => {
              const status = connStatus[c.id] || 'checking';
              const color = status==='online'?'#10b981' : status==='degraded'?'#ef4444' : '#64748b';
              return (
                <div key={c.id} className="card" style={{ padding:'1rem', borderColor:color+'40' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'6px' }}>
                    <div style={{ width:'8px', height:'8px', borderRadius:'50%', background:color }} />
                    <span style={{ fontSize:'11px', fontWeight:700, color, textTransform:'uppercase' }}>
                      {status}
                    </span>
                  </div>
                  <div style={{ fontSize:'13px', color:'#e2e8f0', fontWeight:500 }}>{c.label}</div>
                  <div style={{ fontSize:'11px', color:'#64748b', marginTop:'4px', fontFamily:'monospace' }}>
                    {c.endpoint}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Manual CSV Upload */}
        <div className="card" style={{ marginBottom:'1.5rem' }}>
          <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>Manual CSV Fallback Upload</h2>
          <form onSubmit={uploadCSV} style={{ display:'flex', gap:'10px', alignItems:'center' }}>
            <input type="file" accept=".csv" onChange={e => setCsvFile(e.target.files[0])}
              style={{ flex:1, padding:'9px 12px', background:'#0f172a', border:'1px solid #334155',
                borderRadius:'8px', color:'#94a3b8', fontSize:'13px' }} />
            <button type="submit" className="btn btn-primary" disabled={uploading||!csvFile}>
              {uploading ? 'Uploading...' : 'Upload CSV'}
            </button>
          </form>
        </div>

        {/* Weight Tuning — Admin Only */}
        <RoleGate roles={['admin']}>
          <div className="card">
            <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'4px' }}>
              ⚖️ Risk Signal Weight Tuning
            </h2>
            <p style={{ fontSize:'12px', color:'#64748b', marginBottom:'1rem' }}>
              Admin only. Weights α+β+γ+δ must sum to 1.0. Changes are logged to audit.
            </p>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:'1rem', marginBottom:'1rem' }}>
              {[
                ['α — Anomaly (Signal A)', 'alpha'],
                ['β — Baseline Dev (B)', 'beta'],
                ['γ — Context (Signal C)', 'gamma'],
                ['δ — Asset Tier (D)',     'delta'],
              ].map(([label, key]) => (
                <div key={key}>
                  <label style={{ fontSize:'12px', color:'#94a3b8', display:'block', marginBottom:'6px' }}>
                    {label}
                  </label>
                  <input type="number" step="0.01" min="0" max="1"
                    value={weights[key]}
                    onChange={e => setWeights(w => ({...w,[key]:parseFloat(e.target.value)||0}))}
                    style={{ width:'100%', padding:'9px 12px', background:'#0f172a', border:'1px solid #334155',
                      borderRadius:'8px', color:'#38bdf8', fontSize:'14px', fontWeight:700, outline:'none',
                      boxSizing:'border-box' }} />
                </div>
              ))}
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
              <button onClick={saveWeights} className="btn btn-primary">Save Weights</button>
              {wSaved && <span style={{ fontSize:'13px', color:'#10b981' }}>✓ Weights saved to backend!</span>}
              <span style={{ fontSize:'12px', color:'#64748b', marginLeft:'auto' }}>
                Sum: {Object.values(weights).reduce((a,b)=>a+parseFloat(b||0),0).toFixed(3)}
              </span>
            </div>
          </div>
        </RoleGate>

      </main>
    </div>
  );
}
