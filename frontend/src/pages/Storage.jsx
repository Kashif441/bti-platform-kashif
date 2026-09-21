import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

export default function Storage() {
  const [files, setFiles]   = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/storage/browse').then(r => setFiles(r.data)).catch(() => setFiles([])).finally(() => setLoading(false));
  }, []);

  const download = async (fileId, filename) => {
    const res = await api.get(`/storage/download/${fileId}`);
    window.open(res.data.url, '_blank');
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <h1 style={{ fontSize:'26px', fontWeight:800, marginBottom:'0.5rem' }}>🗄️ Secure File Vault</h1>
        <p style={{ color:'#64748b', fontSize:'13px', marginBottom:'2rem' }}>
          Role-gated backup storage — team_lead / manager / HOD access only
        </p>
        <div className="card" style={{ padding:0, overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:'#1e293b' }}>
                {['File Name','Size','Uploaded By','Upload Date',''].map(h => (
                  <th key={h} style={{ padding:'12px 16px', textAlign:'left',
                    color:'#64748b', fontWeight:600, fontSize:'11px', textTransform:'uppercase' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="5" style={{ padding:'2rem', textAlign:'center', color:'#64748b' }}>Loading...</td></tr>
              ) : files.length===0 ? (
                <tr><td colSpan="5" style={{ padding:'2rem', textAlign:'center', color:'#64748b' }}>No files uploaded yet.</td></tr>
              ) : files.map((f, i) => (
                <tr key={f.id} style={{ borderTop:'1px solid #1e293b', background: i%2===0?'transparent':'rgba(30,41,59,0.3)' }}>
                  <td style={{ padding:'12px 16px', color:'#e2e8f0' }}>📄 {f.filename}</td>
                  <td style={{ padding:'12px 16px', color:'#94a3b8' }}>{f.size_kb ? `${f.size_kb} KB` : '—'}</td>
                  <td style={{ padding:'12px 16px', color:'#94a3b8' }}>{f.uploaded_by || '—'}</td>
                  <td style={{ padding:'12px 16px', color:'#64748b', fontSize:'12px' }}>
                    {f.created_at ? new Date(f.created_at).toLocaleDateString() : '—'}
                  </td>
                  <td style={{ padding:'12px 16px' }}>
                    <button onClick={() => download(f.id, f.filename)} className="btn"
                      style={{ background:'rgba(56,189,248,0.15)', color:'#38bdf8',
                        border:'1px solid rgba(56,189,248,0.3)', fontSize:'12px', padding:'5px 12px' }}>
                      ⬇ Download
                    </button>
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
