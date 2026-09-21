import React, { useEffect, useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const TIER_COLORS = { 1:'#ef4444', 2:'#f97316', 3:'#eab308', 4:'#10b981' };
const BLANK = { name:'', asset_type:'', tier:1, d_score:1.0 };

export default function Assets() {
  const [assets, setAssets]     = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId]     = useState(null); // null = add mode, number = edit mode
  const [form, setForm]         = useState(BLANK);

  useEffect(() => {
    api.get('/assets').then(r => setAssets(r.data)).catch(() => setAssets([]));
  }, []);

  const openAdd = () => { setEditId(null); setForm(BLANK); setShowForm(true); };
  const openEdit = (a) => { setEditId(a.id); setForm({ name:a.name, asset_type:a.asset_type, tier:a.tier, d_score:a.d_score }); setShowForm(true); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (editId) {
      const res = await api.put(`/assets/${editId}`, form);
      setAssets(prev => prev.map(a => a.id===editId ? res.data : a));
    } else {
      const res = await api.post('/assets', form);
      setAssets(prev => [...prev, res.data]);
    }
    setShowForm(false); setEditId(null); setForm(BLANK);
  };

  const handleDelete = async (id) => {
    await api.delete(`/assets/${id}`).catch(() => {});
    setAssets(prev => prev.filter(x => x.id!==id));
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'26px', fontWeight:800 }}>🏛️ Asset Registry</h1>
            <p style={{ color:'#64748b', fontSize:'13px', marginTop:'4px' }}>Crown Jewel catalog — admin only</p>
          </div>
          <button onClick={showForm ? ()=>setShowForm(false) : openAdd} className="btn btn-primary">
            {showForm ? 'Cancel' : '+ Add Asset'}
          </button>
        </div>

        {/* Add / Edit Form */}
        {showForm && (
          <div className="card" style={{ marginBottom:'1.5rem' }}>
            <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>
              {editId ? `✏️ Edit Asset #${editId}` : 'New Asset'}
            </h2>
            <form onSubmit={handleSubmit} style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1rem' }}>
              {[['Asset Name','name','text','e.g. Payroll Database'],['Asset Type','asset_type','text','e.g. database, server, api']]
                .map(([label,key,type,ph]) => (
                <div key={key}>
                  <label style={{ fontSize:'12px', color:'#94a3b8', display:'block', marginBottom:'5px' }}>{label}</label>
                  <input type={type} value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}
                    placeholder={ph} required
                    style={{ width:'100%', padding:'9px 12px', background:'#0f172a', border:'1px solid #334155',
                      borderRadius:'8px', color:'#f1f5f9', fontSize:'13px', outline:'none' }} />
                </div>
              ))}
              <div>
                <label style={{ fontSize:'12px', color:'#94a3b8', display:'block', marginBottom:'5px' }}>Sensitivity Tier</label>
                <select value={form.tier} onChange={e=>setForm(f=>({...f,tier:parseInt(e.target.value)}))}
                  style={{ width:'100%', padding:'9px 12px', background:'#0f172a', border:'1px solid #334155',
                    borderRadius:'8px', color:'#f1f5f9', fontSize:'13px', outline:'none' }}>
                  <option value={1}>Tier 1 — Crown Jewel (D=1.0)</option>
                  <option value={2}>Tier 2 — Sensitive (D=0.75)</option>
                  <option value={3}>Tier 3 — Internal (D=0.50)</option>
                  <option value={4}>Tier 4 — Public (D=0.25)</option>
                </select>
              </div>
              <div style={{ display:'flex', alignItems:'flex-end' }}>
                <button type="submit" className="btn btn-primary" style={{ width:'100%', padding:'10px' }}>
                  {editId ? 'Save Changes' : 'Add Asset'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Assets Table */}
        <div className="card" style={{ padding:0, overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:'#1e293b' }}>
                {['ID','Asset Name','Type','Tier','D-Score','Actions'].map(h => (
                  <th key={h} style={{ padding:'12px 16px', textAlign:'left',
                    color:'#64748b', fontWeight:600, fontSize:'11px', textTransform:'uppercase' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {assets.map((a, i) => (
                <tr key={a.id} style={{ borderTop:'1px solid #1e293b',
                  background:i%2===0?'transparent':'rgba(30,41,59,0.3)' }}>
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>{a.id}</td>
                  <td style={{ padding:'12px 16px', color:'#e2e8f0', fontWeight:500 }}>{a.name}</td>
                  <td style={{ padding:'12px 16px', color:'#94a3b8' }}>{a.asset_type}</td>
                  <td style={{ padding:'12px 16px' }}>
                    <span style={{ padding:'2px 10px', borderRadius:'999px', fontSize:'11px', fontWeight:700,
                      color:TIER_COLORS[a.tier], background:TIER_COLORS[a.tier]+'20',
                      border:`1px solid ${TIER_COLORS[a.tier]}40` }}>Tier {a.tier}</span>
                  </td>
                  <td style={{ padding:'12px 16px', color:'#38bdf8', fontWeight:600 }}>{a.d_score}</td>
                  <td style={{ padding:'12px 16px', display:'flex', gap:'12px' }}>
                    <button onClick={() => openEdit(a)}
                      style={{ fontSize:'11px', color:'#38bdf8', background:'transparent',
                        border:'none', cursor:'pointer', fontWeight:600 }}>Edit</button>
                    <button onClick={() => handleDelete(a.id)}
                      style={{ fontSize:'11px', color:'#ef4444', background:'transparent',
                        border:'none', cursor:'pointer', fontWeight:600 }}>Delete</button>
                  </td>
                </tr>
              ))}
              {assets.length===0 && (
                <tr><td colSpan="6" style={{ padding:'2rem',textAlign:'center',color:'#64748b' }}>
                  No assets registered.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
