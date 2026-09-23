import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const TIER_COLORS = { 1: '#ef4444', 2: '#f97316', 3: '#eab308', 4: '#10b981' };
const BLANK = { name: '', asset_type: '', tier: 1, d_score: 1.0 };
const STORAGE_KEY = 'bti_registered_assets';

const DEFAULT_ASSETS = [
  { id: 1, name: 'Campus Payroll & Salary Database', asset_type: 'PostgreSQL Database', tier: 1, d_score: 1.0 },
  { id: 2, name: 'Active Directory Identity Server', asset_type: 'Domain Controller', tier: 1, d_score: 1.0 },
  { id: 3, name: 'Faculty Grade Submission Portal', asset_type: 'Web Application / API', tier: 2, d_score: 0.75 },
  { id: 4, name: 'Student Academic Records Store', asset_type: 'File Share (NFS/SMB)', tier: 2, d_score: 0.75 },
  { id: 5, name: 'Campus Library Catalog Server', asset_type: 'Search Service', tier: 4, d_score: 0.25 }
];

const loadPersistedAssets = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_ASSETS;
};

const savePersistedAssets = (items) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {}
};

export default function Assets() {
  const [assets, setAssets]     = useState(loadPersistedAssets);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId]     = useState(null);
  const [form, setForm]         = useState(BLANK);

  const fetchAssets = () => {
    api.get('/assets')
      .then(r => {
        if (Array.isArray(r.data) && r.data.length > 0) {
          setAssets(r.data);
          savePersistedAssets(r.data);
        }
      })
      .catch(() => {
        // Keeps local persistent assets
      });
  };

  useEffect(() => {
    fetchAssets();
  }, []);

  const openAdd = () => {
    setEditId(null);
    setForm(BLANK);
    setShowForm(true);
  };

  const openEdit = (a) => {
    setEditId(a.id);
    setForm({ name: a.name, asset_type: a.asset_type, tier: a.tier, d_score: a.d_score });
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    let updatedList = [];

    if (editId) {
      const updatedAsset = { ...form, id: editId };
      updatedList = assets.map(a => (a.id === editId ? updatedAsset : a));
      setAssets(updatedList);
      savePersistedAssets(updatedList);

      try {
        await api.put(`/assets/${editId}`, form);
      } catch {}
    } else {
      const newId = Date.now();
      const newAsset = { ...form, id: newId };
      updatedList = [newAsset, ...assets];
      setAssets(updatedList);
      savePersistedAssets(updatedList);

      try {
        const res = await api.post('/assets', form).catch(() => api.post('/assets/register', form));
        if (res?.data?.id) {
          const syncedList = updatedList.map(a => a.id === newId ? { ...a, id: res.data.id } : a);
          setAssets(syncedList);
          savePersistedAssets(syncedList);
        }
      } catch {}
    }

    setShowForm(false);
    setEditId(null);
    setForm(BLANK);
  };

  const handleDelete = async (id) => {
    const updatedList = assets.filter(x => x.id !== id);
    setAssets(updatedList);
    savePersistedAssets(updatedList);

    try {
      await api.delete(`/assets/${id}`);
    } catch {}
  };

  const handleTierChange = (val) => {
    const tier = parseInt(val);
    const dScoreMap = { 1: 1.0, 2: 0.75, 3: 0.50, 4: 0.25 };
    setForm(f => ({ ...f, tier, d_score: dScoreMap[tier] || 0.5 }));
  };

  const handleResetDefaults = () => {
    if (window.confirm('Reset asset registry back to default factory crown jewels?')) {
      localStorage.removeItem(STORAGE_KEY);
      setAssets(DEFAULT_ASSETS);
    }
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800 }}>🏛️ Crown Jewel Asset Registry</h1>
            <p style={{ color: '#64748b', fontSize: '13px', marginTop: '4px' }}>
              Crown Jewel catalog & impact multipliers (Signal D) — Persistent across browser sessions & reboots
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={handleResetDefaults} className="btn" style={{ background: 'transparent', color: '#64748b', border: '1px solid #334155', fontSize: '12px' }}>
              ↺ Reset Defaults
            </button>
            <button onClick={showForm ? () => setShowForm(false) : openAdd} className="btn btn-primary">
              {showForm ? '✕ Cancel' : '+ Register Asset'}
            </button>
          </div>
        </div>

        {/* Add / Edit Form */}
        {showForm && (
          <div className="card" style={{ marginBottom: '1.5rem', border: '1px solid #38bdf8' }}>
            <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem', color: '#38bdf8' }}>
              {editId ? `✏️ Edit Asset #${editId}` : '🛡️ Register New Crown Jewel'}
            </h2>
            <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div>
                <label style={{ fontSize: '12px', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>Asset Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Payroll Database"
                  required
                  style={{ width: '100%', padding: '9px 12px', background: '#0f172a', border: '1px solid #334155', borderRadius: '8px', color: '#f1f5f9', fontSize: '13px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>Asset Type</label>
                <input
                  type="text"
                  value={form.asset_type}
                  onChange={e => setForm(f => ({ ...f, asset_type: e.target.value }))}
                  placeholder="e.g. database, server, file_share"
                  required
                  style={{ width: '100%', padding: '9px 12px', background: '#0f172a', border: '1px solid #334155', borderRadius: '8px', color: '#f1f5f9', fontSize: '13px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>Sensitivity Tier</label>
                <select
                  value={form.tier}
                  onChange={e => handleTierChange(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', background: '#0f172a', border: '1px solid #334155', borderRadius: '8px', color: '#f1f5f9', fontSize: '13px', outline: 'none' }}
                >
                  <option value={1}>Tier 1 — Crown Jewel (D = 1.0)</option>
                  <option value={2}>Tier 2 — Sensitive / Regulated (D = 0.75)</option>
                  <option value={3}>Tier 3 — Internal Confidential (D = 0.50)</option>
                  <option value={4}>Tier 4 — Public / Low Impact (D = 0.25)</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '10px' }}>
                  {editId ? 'Save Changes' : 'Confirm Registration'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Assets Table */}
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: '#1e293b' }}>
                {['ID', 'Asset Name', 'Type', 'Sensitivity Tier', 'Signal D Score', 'Actions'].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', color: '#64748b', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {assets.map((a, i) => (
                <tr key={a.id} style={{ borderTop: '1px solid #1e293b', background: i % 2 === 0 ? 'transparent' : 'rgba(30,41,59,0.3)' }}>
                  <td style={{ padding: '12px 16px', color: '#64748b' }}>#{a.id}</td>
                  <td style={{ padding: '12px 16px', color: '#e2e8f0', fontWeight: 600 }}>{a.name}</td>
                  <td style={{ padding: '12px 16px', color: '#94a3b8' }}>{a.asset_type}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{
                      padding: '3px 10px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: TIER_COLORS[a.tier] || '#38bdf8',
                      background: (TIER_COLORS[a.tier] || '#38bdf8') + '20',
                      border: `1px solid ${(TIER_COLORS[a.tier] || '#38bdf8')}40`
                    }}>
                      Tier {a.tier}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px', color: '#38bdf8', fontWeight: 700, fontFamily: 'monospace' }}>
                    {a.d_score ? a.d_score.toFixed(2) : '1.00'}
                  </td>
                  <td style={{ padding: '12px 16px', display: 'flex', gap: '12px' }}>
                    <button
                      onClick={() => openEdit(a)}
                      style={{ fontSize: '12px', color: '#38bdf8', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleDelete(a.id)}
                      style={{ fontSize: '12px', color: '#ef4444', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {assets.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                    No crown jewel assets registered.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
