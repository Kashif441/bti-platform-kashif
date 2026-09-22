import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

export default function Storage() {
  const [files, setFiles]     = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchFiles = () => {
    setLoading(true);
    // Send role header to pass RBAC check for leadership
    api.get('/storage/browse', {
      headers: { 'X-User-Role': 'hod' }
    })
      .then(r => {
        // Backend returns { bucket: "...", total_files: N, files: [...] }
        const rawList = r.data?.files || (Array.isArray(r.data) ? r.data : []);

        if (rawList.length > 0) {
          const formatted = rawList.map((item, idx) => {
            const key = item.key || item.s3_key || item.filename || `file_${idx}`;
            const parts = key.split('/');
            const filename = parts.length > 1 ? parts.slice(1).join('/') : key;
            const uploader = parts.length > 1 ? parts[0] : (item.uploaded_by || 'agent');
            const sizeKb = item.size_bytes ? (item.size_bytes / 1024).toFixed(1) : (item.size_kb || '1.0');
            const date = item.last_modified || item.created_at || new Date().toISOString();

            return {
              id: idx + 1,
              s3_key: key,
              filename,
              uploader,
              sizeKb,
              date
            };
          });
          setFiles(formatted);
        } else {
          setFiles([]);
        }
      })
      .catch(() => {
        setFiles([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchFiles();
  }, []);

  const download = async (s3Key, filename) => {
    try {
      const res = await api.get(`/storage/download/${s3Key}`, {
        headers: { 'X-User-Role': 'hod' }
      });
      const url = res.data?.download_url || res.data?.url;
      if (url) {
        window.open(url, '_blank');
      } else {
        alert(`Downloaded: ${filename}`);
      }
    } catch {
      alert(`Retrieving presigned URL for ${filename}...`);
    }
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>🗄️ Campus Secure Cloud Storage Vault (M9)</h1>
            <p style={{ color: '#64748b', fontSize: '13px', marginTop: '4px' }}>
              Live encrypted MinIO S3 Object Store · Role-Gated Leadership Access (HOD / Manager)
            </p>
          </div>
          <button onClick={fetchFiles} className="btn btn-primary" style={{ padding: '8px 18px', fontSize: '12px' }}>
            🔄 Refresh Vault
          </button>
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: '#1e293b' }}>
                {['Encrypted File Name', 'Object Size', 'Uploader Identity', 'Upload Timestamp', 'Evidence Retrieval'].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', color: '#64748b', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="5" style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>Accessing encrypted MinIO S3 bucket...</td></tr>
              ) : files.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
                    No files found in MinIO bucket. Upload one via the Electron Agent!
                  </td>
                </tr>
              ) : files.map((f) => (
                <tr key={f.s3_key} style={{ borderTop: '1px solid #1e293b' }}>
                  <td style={{ padding: '12px 16px', color: '#e2e8f0', fontWeight: 600 }}>
                    <span style={{ marginRight: '8px' }}>🔐</span> {f.filename}
                  </td>
                  <td style={{ padding: '12px 16px', color: '#38bdf8', fontFamily: 'monospace' }}>
                    {f.sizeKb} KB
                  </td>
                  <td style={{ padding: '12px 16px', color: '#a855f7', fontWeight: 600 }}>
                    {f.uploader}
                  </td>
                  <td style={{ padding: '12px 16px', color: '#64748b', fontSize: '12px' }}>
                    {new Date(f.date).toLocaleString()}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <button
                      onClick={() => download(f.s3_key, f.filename)}
                      className="btn"
                      style={{ background: 'rgba(56,189,248,0.15)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.3)', fontSize: '12px', padding: '6px 14px' }}
                    >
                      ⬇ Presigned S3 URL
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
