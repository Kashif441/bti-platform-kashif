import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const ENTITY_TYPES = ['ALL','user','incident','risk_score','alert','storage'];

export default function Audit() {
  const [logs, setLogs]         = useState([]);
  const [actor, setActor]       = useState('');
  const [entityType, setEntityType] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate]     = useState('');
  const [loading, setLoading]   = useState(true);

  const fetchLogs = () => {
    const params = new URLSearchParams();
    if (fromDate)  params.append('from', fromDate);
    if (toDate)    params.append('to', toDate);
    if (entityType!=='ALL') params.append('entity_type', entityType);
    setLoading(true);
    api.get(`/audit?${params.toString()}`)
      .then(r => setLogs(r.data))
      .catch(() => setLogs([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchLogs(); }, []);

  const downloadCSV = () => window.open(`http://localhost:8000/api/v1/audit/export?format=csv`, '_blank');
  const downloadPDF = () => window.open(`http://localhost:8000/api/v1/audit/export?format=pdf`, '_blank');

  const filtered = actor.trim()
    ? logs.filter(l => l.actor?.toLowerCase().includes(actor.toLowerCase()))
    : logs;

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'26px', fontWeight:800 }}>📋 Compliance Audit Log</h1>
            <p style={{ color:'#64748b', fontSize:'13px', marginTop:'4px' }}>
              Immutable, tamper-evident audit trail — read only
            </p>
          </div>
          <div style={{ display:'flex', gap:'8px' }}>
            <button onClick={downloadCSV} className="btn"
              style={{ background:'rgba(56,189,248,0.15)', color:'#38bdf8',
                border:'1px solid rgba(56,189,248,0.3)', fontSize:'12px' }}>⬇ Download CSV</button>
            <button onClick={downloadPDF} className="btn"
              style={{ background:'rgba(168,85,247,0.15)', color:'#a855f7',
                border:'1px solid rgba(168,85,247,0.3)', fontSize:'12px' }}>⬇ Download PDF</button>
          </div>
        </div>

        {/* Filters — PATCHED: actor + date range + entity_type */}
        <div style={{ display:'flex', gap:'10px', flexWrap:'wrap', marginBottom:'1.25rem', alignItems:'flex-end' }}>
          <div>
            <label style={{ fontSize:'11px',color:'#64748b',display:'block',marginBottom:'4px' }}>ACTOR</label>
            <input type="text" value={actor} onChange={e=>setActor(e.target.value)}
              placeholder="e.g. user:bilal"
              style={{ padding:'8px 12px', background:'#1e293b', border:'1px solid #334155',
                borderRadius:'8px', color:'#f1f5f9', fontSize:'13px', outline:'none', width:'200px' }} />
          </div>
          <div>
            <label style={{ fontSize:'11px',color:'#64748b',display:'block',marginBottom:'4px' }}>ENTITY TYPE</label>
            <select value={entityType} onChange={e=>setEntityType(e.target.value)}
              style={{ padding:'8px 12px', background:'#1e293b', border:'1px solid #334155',
                borderRadius:'8px', color:'#f1f5f9', fontSize:'13px', outline:'none' }}>
              {ENTITY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize:'11px',color:'#64748b',display:'block',marginBottom:'4px' }}>FROM</label>
            <input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}
              style={{ padding:'8px 12px', background:'#1e293b', border:'1px solid #334155',
                borderRadius:'8px', color:'#f1f5f9', fontSize:'13px', outline:'none' }} />
          </div>
          <div>
            <label style={{ fontSize:'11px',color:'#64748b',display:'block',marginBottom:'4px' }}>TO</label>
            <input type="date" value={toDate} onChange={e=>setToDate(e.target.value)}
              style={{ padding:'8px 12px', background:'#1e293b', border:'1px solid #334155',
                borderRadius:'8px', color:'#f1f5f9', fontSize:'13px', outline:'none' }} />
          </div>
          <button onClick={fetchLogs} className="btn btn-primary" style={{ padding:'8px 16px', fontSize:'13px' }}>
            Apply Filters
          </button>
        </div>

        {/* Audit Table */}
        <div className="card" style={{ padding:0, overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:'#1e293b' }}>
                {['ID','Actor','Action','Entity','Entity ID','Timestamp'].map(h => (
                  <th key={h} style={{ padding:'12px 16px', textAlign:'left',
                    color:'#64748b', fontWeight:600, fontSize:'11px', textTransform:'uppercase' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="6" style={{ padding:'2rem', textAlign:'center', color:'#64748b' }}>Loading...</td></tr>
              ) : filtered.map((log, i) => (
                <tr key={log.id} style={{ borderTop:'1px solid #1e293b',
                  background: i%2===0 ? 'transparent' : 'rgba(30,41,59,0.3)' }}>
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>{log.id}</td>
                  <td style={{ padding:'12px 16px', color:'#38bdf8', fontFamily:'monospace', fontSize:'12px' }}>{log.actor}</td>
                  <td style={{ padding:'12px 16px', color:'#a855f7', fontWeight:600 }}>{log.action}</td>
                  <td style={{ padding:'12px 16px', color:'#94a3b8' }}>{log.entity_type}</td>
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>{log.entity_id ?? '—'}</td>
                  <td style={{ padding:'12px 16px', color:'#64748b', fontSize:'12px' }}>
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
