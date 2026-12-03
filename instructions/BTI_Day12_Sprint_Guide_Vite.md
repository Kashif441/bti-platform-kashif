# 🚀 BTI Platform - Day 12 Sprint Guide (PATCHED)
**Date:** 2026-09-24 (Day 12 of 15)
**Phase:** Phase 4 - Frontend Development (React + Vite)
**Theme:** Alert Inbox + Asset Registry + Audit Viewer + NLP Threat Hunt + Recharts Heatmap Grid
**Branch:** `feature/frontend-core`

> **Patches vs original:** Heatmap now uses **Recharts** (master plan requirement) with dept drill-down trend line · AlertCard shows **SHAP plain-language summary** · Audit has **date + entity_type filters** · Asset Registry has **Edit** button

---

## 🎯 Day 12 Goal & Overview

Building on Day 11's auth + core pages, Day 12 expands the platform with investigation and compliance tools:

1. **NLP Threat Hunt Console (Moueed):** `/hunt` page with a natural-language search bar ("show users who accessed payroll after midnight"), query chips, and a chronological behavioral event timeline from `POST /api/v1/hunt/query`.
2. **Analyst Feedback Widget (Moueed):** True Positive / False Positive verdict buttons added to the UBA profile (`/users/:userId`) calling `POST /api/v1/anomaly/feedback`.
3. **Department Risk Heatmap Grid (Kashif):** `/heatmap` full-page view with color-coded department tiles, trend drill-down, and manual refresh button calling `POST /heatmap/refresh`.
4. **Asset Registry Admin UI (Kashif):** `/assets` page for admins to catalog crown jewels, assign Tier 1–4 sensitivity, and configure D-scores.
5. **Real-Time Alert Inbox (Hamza):** `/alerts` page polling `GET /alerts` every 15 seconds, with AlertCard components and one-click acknowledgment.
6. **Compliance Audit Viewer (Hamza):** `/audit` page with read-only immutable audit trail, date/actor filters, and CSV + PDF download buttons.

---

## 👥 Task Breakdown by Developer

```
           ┌───────────────────────────────────────────────────────────────┐
           │                      DAY 12 SPRINT                            │
           └───────────────────────────────────────────────────────────────┘
   ┌────────────────────────┬──────────────────────────┬────────────────────────┐
   ▼                        ▼                          ▼
👤 Moueed (Hunt + Feedback) 👤 Kashif (Heatmap + Assets) 👤 Hamza (Alerts + Audit)
- src/pages/Hunt.jsx        - src/pages/Heatmap.jsx     - src/pages/Alerts.jsx
  (NLP search + timeline)   - src/pages/Assets.jsx      - src/pages/Audit.jsx
- Feedback buttons on       (Crown Jewel tier manager)  - src/pages/Storage.jsx
  UserProfile.jsx                                       (file vault browser)
```

> **Prerequisite:** Add new routes to `src/App.jsx`:
> ```jsx
> import Hunt    from './pages/Hunt';
> import Heatmap from './pages/Heatmap';
> import Assets  from './pages/Assets';
> import Alerts  from './pages/Alerts';
> import Audit   from './pages/Audit';
> import Storage from './pages/Storage';
> // Inside <Routes>:
> <Route path="/hunt"    element={<PrivateRoute><Hunt /></PrivateRoute>} />
> <Route path="/heatmap" element={<PrivateRoute><Heatmap /></PrivateRoute>} />
> <Route path="/assets"  element={<PrivateRoute><Assets /></PrivateRoute>} />
> <Route path="/alerts"  element={<PrivateRoute><Alerts /></PrivateRoute>} />
> <Route path="/audit"   element={<PrivateRoute><Audit /></PrivateRoute>} />
> <Route path="/storage" element={<PrivateRoute><Storage /></PrivateRoute>} />
> ```

---

## 👤 Moueed's Tasks - NLP Threat Hunt & Feedback

### Task 1: NLP Threat Hunt Console (`src/pages/Hunt.jsx`)

```jsx
import React, { useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const QUERY_CHIPS = [
  'show users who accessed payroll after midnight',
  'find file downloads above 100MB in the last 7 days',
  'list logins from new devices this week',
  'show after-hours email forwards to external domains',
];

export default function Hunt() {
  const [query, setQuery]     = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  const runQuery = async (q) => {
    const queryText = q || query;
    if (!queryText.trim()) return;
    setLoading(true); setError(''); setResults([]);
    try {
      const res = await api.post('/hunt/query', { query: queryText });
      setResults(res.data.results || res.data || []);
    } catch {
      setError('Query failed. Check that the backend NLP service is running.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <h1 style={{ fontSize:'26px', fontWeight:800, marginBottom:'0.5rem' }}>
          🔍 NLP Threat Hunt Console
        </h1>
        <p style={{ color:'#64748b', fontSize:'13px', marginBottom:'2rem' }}>
          Query behavioral event data using natural language.
        </p>

        {/* Search Bar */}
        <div className="card" style={{ marginBottom:'1.5rem' }}>
          <div style={{ display:'flex', gap:'10px' }}>
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => e.key==='Enter' && runQuery()}
              placeholder='e.g. "show users who accessed payroll after midnight"'
              style={{ flex:1, padding:'12px 16px', background:'#0f172a',
                border:'1px solid #334155', borderRadius:'10px',
                color:'#f1f5f9', fontSize:'14px', outline:'none' }}
            />
            <button onClick={() => runQuery()} className="btn btn-primary"
              style={{ padding:'12px 24px' }} disabled={loading}>
              {loading ? '...' : 'Hunt →'}
            </button>
          </div>

          {/* Query Chips */}
          <div style={{ display:'flex', flexWrap:'wrap', gap:'8px', marginTop:'1rem' }}>
            {QUERY_CHIPS.map(chip => (
              <button key={chip} onClick={() => { setQuery(chip); runQuery(chip); }}
                style={{ padding:'5px 12px', background:'rgba(56,189,248,0.08)',
                  border:'1px solid rgba(56,189,248,0.2)', borderRadius:'999px',
                  fontSize:'12px', color:'#94a3b8', cursor:'pointer' }}>
                {chip}
              </button>
            ))}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div style={{ background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.3)',
            color:'#ef4444', padding:'12px 16px', borderRadius:'10px', marginBottom:'1rem', fontSize:'13px' }}>
            {error}
          </div>
        )}

        {/* Results Timeline */}
        {results.length > 0 && (
          <div className="card">
            <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>
              {results.length} Events Found
            </h2>
            <div style={{ display:'flex', flexDirection:'column', gap:'10px' }}>
              {results.map((evt, i) => (
                <div key={i} style={{ display:'flex', gap:'16px', alignItems:'flex-start',
                  padding:'12px 14px', background:'rgba(15,23,42,0.6)',
                  border:'1px solid #1e293b', borderRadius:'10px' }}>
                  <div style={{ minWidth:'80px', fontSize:'11px', color:'#64748b',
                    fontWeight:600, paddingTop:'2px' }}>
                    {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : `Event ${i+1}`}
                  </div>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:'13px', color:'#e2e8f0', fontWeight:500 }}>
                      {evt.user_id && <span style={{ color:'#38bdf8' }}>{evt.user_id} · </span>}
                      {evt.event_type || evt.action || 'Behavioral Event'}
                    </div>
                    {evt.detail && (
                      <div style={{ fontSize:'12px', color:'#94a3b8', marginTop:'4px' }}>
                        {typeof evt.detail === 'string' ? evt.detail : JSON.stringify(evt.detail)}
                      </div>
                    )}
                  </div>
                  {evt.risk_score && (
                    <div style={{ minWidth:'50px', textAlign:'right' }}>
                      <span className={`badge badge-${evt.risk_score>=75?'critical':evt.risk_score>=50?'high':'medium'}`}>
                        {evt.risk_score}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {results.length===0 && !loading && !error && (
          <div style={{ textAlign:'center', color:'#334155', padding:'3rem',
            border:'2px dashed #1e293b', borderRadius:'12px', fontSize:'14px' }}>
            Run a query to see behavioral event results.
          </div>
        )}
      </div>
    </div>
  );
}
```

---

### Task 2: Add Analyst Feedback Buttons to UBA Page (`src/pages/UserProfile.jsx`)

Add this section below the charts grid in `UserProfile.jsx`:

```jsx
// Add state at top of UserProfile component:
const [feedback, setFeedback] = useState(null);
const [feedbackNote, setFeedbackNote] = useState('');

// Add this function inside the component:
const submitFeedback = async (verdict) => {
  await api.post('/anomaly/feedback', {
    user_id: userId,
    verdict,              // "true_positive" or "false_positive"
    analyst_note: feedbackNote,
  });
  setFeedback(verdict);
};

// Add this JSX block after the charts grid:
<div className="card" style={{ marginTop:'1.5rem' }}>
  <h3 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>
    📝 SOC Analyst Verdict
  </h3>
  {feedback ? (
    <div style={{ padding:'12px 16px', borderRadius:'10px',
      background: feedback==='true_positive' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)',
      color: feedback==='true_positive' ? '#ef4444' : '#10b981',
      border: `1px solid ${feedback==='true_positive' ? 'rgba(239,68,68,0.3)' : 'rgba(16,185,129,0.3)'}`,
      fontSize:'14px', fontWeight:600 }}>
      ✓ Marked as {feedback==='true_positive' ? 'True Positive - Confirmed Threat' : 'False Positive - Dismissed'}
    </div>
  ) : (
    <div>
      <textarea
        value={feedbackNote}
        onChange={e => setFeedbackNote(e.target.value)}
        placeholder="Optional: Add investigation notes..."
        style={{ width:'100%', height:'80px', padding:'10px 12px',
          background:'#0f172a', border:'1px solid #334155', borderRadius:'8px',
          color:'#f1f5f9', fontSize:'13px', outline:'none', resize:'vertical',
          marginBottom:'12px' }}
      />
      <div style={{ display:'flex', gap:'10px' }}>
        <button onClick={() => submitFeedback('true_positive')} className="btn btn-danger">
          🚨 True Positive - Confirm Threat
        </button>
        <button onClick={() => submitFeedback('false_positive')} className="btn"
          style={{ background:'rgba(16,185,129,0.15)', color:'#10b981',
            border:'1px solid rgba(16,185,129,0.3)' }}>
          ✅ False Positive - Dismiss Alert
        </button>
      </div>
    </div>
  )}
</div>
```

---

## 👤 Kashif's Tasks - Heatmap Grid & Asset Registry

### Task 1: Department Risk Heatmap - PATCHED ✅ (`src/pages/Heatmap.jsx`)

> **Patched:** Uses **Recharts** `ResponsiveContainer + BarChart` for the main grid (master plan requirement) + department **trend drill-down** line chart on click (`GET /heatmap/departments/{dept}/trend`).

```jsx
import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip,
  Cell, LineChart, Line, CartesianGrid, Legend
} from 'recharts';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const getRiskColor = s => s>=75?'#ef4444':s>=50?'#f97316':s>=25?'#eab308':'#10b981';

export default function Heatmap() {
  const [depts, setDepts]         = useState([]);
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected]   = useState(null); // dept name for drill-down
  const [trendData, setTrendData] = useState([]);
  const [trendLoading, setTrendLoading] = useState(false);

  const fetchDepts = () => {
    setLoading(true);
    api.get('/heatmap/departments')
      .then(r => setDepts(r.data))
      .catch(() => setDepts([]))
      .finally(() => setLoading(false));
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await api.get('/heatmap/refresh').catch(() => {});
    fetchDepts();
    setRefreshing(false);
  };

  const handleDeptClick = (dept) => {
    if (selected === dept) { setSelected(null); setTrendData([]); return; }
    setSelected(dept);
    setTrendLoading(true);
    api.get(`/heatmap/departments/${encodeURIComponent(dept)}/trend`)
      .then(r => setTrendData(r.data))
      .catch(() => setTrendData([]))
      .finally(() => setTrendLoading(false));
  };

  useEffect(() => { fetchDepts(); }, []);

  const chartData = depts.map(d => ({
    dept: d.department,
    score: Math.round(d.avg_risk_score),
    users: d.user_count || 0,
  }));

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'26px', fontWeight:800 }}>Department Risk Heatmap</h1>
            <p style={{ color:'#64748b', fontSize:'13px', marginTop:'4px' }}>
              Click a department bar to drill into its 7-day risk trend
            </p>
          </div>
          <button onClick={handleRefresh} className="btn btn-primary" disabled={refreshing}>
            {refreshing ? 'Refreshing...' : '🔄 Refresh Cache'}
          </button>
        </div>

        {/* Main Recharts Bar Chart - RiskHeatmapGrid */}
        <div className="card" style={{ marginBottom:'1.5rem' }}>
          <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'1rem' }}>Risk Heatmap Grid</h2>
          {loading ? (
            <div style={{ textAlign:'center', color:'#64748b', padding:'3rem' }}>Loading...</div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData} margin={{ top:10, right:20, left:-10, bottom:10 }}
                onClick={e => e?.activePayload && handleDeptClick(e.activePayload[0]?.payload?.dept)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                <XAxis dataKey="dept" stroke="#94a3b8" fontSize={11} />
                <YAxis domain={[0,100]} stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  cursor={{ fill:'rgba(56,189,248,0.05)' }}
                  contentStyle={{ backgroundColor:'#0f172a',borderColor:'#334155',borderRadius:'8px',color:'#fff' }}
                  formatter={(v,n,item) => [`Score: ${v}`, `${item.payload.users} users`]}
                />
                <Bar dataKey="score" radius={[6,6,0,0]} cursor="pointer">
                  {chartData.map((entry, i) => (
                    <Cell key={i}
                      fill={getRiskColor(entry.score)}
                      opacity={selected && selected!==entry.dept ? 0.35 : 1}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Drill-Down Trend Line Chart */}
        {selected && (
          <div className="card">
            <h2 style={{ fontSize:'15px', fontWeight:700, marginBottom:'4px' }}>
              7-Day Risk Trend - {selected}
              <button onClick={() => { setSelected(null); setTrendData([]); }}
                style={{ marginLeft:'12px', fontSize:'11px', color:'#64748b',
                  background:'transparent', border:'none', cursor:'pointer' }}>✕ Close</button>
            </h2>
            {trendLoading ? (
              <div style={{ textAlign:'center', color:'#64748b', padding:'2rem' }}>Loading trend...</div>
            ) : trendData.length === 0 ? (
              <div style={{ textAlign:'center', color:'#64748b', padding:'2rem', fontSize:'13px' }}>
                No trend data available.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={trendData} margin={{ top:10, right:20, left:-10, bottom:5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis domain={[0,100]} stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor:'#0f172a',borderColor:'#334155',borderRadius:'8px',color:'#fff' }} />
                  <Legend wrapperStyle={{ fontSize:'12px' }} />
                  <Line type="monotone" dataKey="avg_risk_score" name="Avg Risk Score"
                    stroke={getRiskColor(trendData[trendData.length-1]?.avg_risk_score || 0)}
                    strokeWidth={3} dot={{ r:4 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
```

### Task 2: Asset Registry - PATCHED ✅ (`src/pages/Assets.jsx`)

> **Patched:** Added **Edit** button and inline edit form (master plan says list/**add/edit**/delete).

```jsx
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
            <p style={{ color:'#64748b', fontSize:'13px', marginTop:'4px' }}>Crown Jewel catalog - admin only</p>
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
                  <option value={1}>Tier 1 - Crown Jewel (D=1.0)</option>
                  <option value={2}>Tier 2 - Sensitive (D=0.75)</option>
                  <option value={3}>Tier 3 - Internal (D=0.50)</option>
                  <option value={4}>Tier 4 - Public (D=0.25)</option>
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
```

---

## 👤 Hamza's Tasks - Alerts & Audit

### Task 1: Real-Time Alert Inbox - PATCHED ✅ (`src/pages/Alerts.jsx`)

> **Patched:** AlertCard now shows the **SHAP plain-language summary** below the risk score (master plan: "risk score badge + SHAP summary + acknowledge button").

```jsx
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

          {/* SHAP plain-language summary - patched from master plan */}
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
            ✅ No active alerts - all clear.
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
```

### Task 2: Compliance Audit Viewer - PATCHED ✅ (`src/pages/Audit.jsx`)

> **Patched:** Added **date range filter** (from/to) and **entity_type dropdown** (master plan: "date/entity filters").

```jsx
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
              Immutable, tamper-evident audit trail - read only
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

        {/* Filters - PATCHED: actor + date range + entity_type */}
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
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>{log.entity_id ?? '-'}</td>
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
```

### Task 3: Storage File Vault (`src/pages/Storage.jsx`)

```jsx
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
          Role-gated backup storage - team_lead / manager / HOD access only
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
                  <td style={{ padding:'12px 16px', color:'#94a3b8' }}>{f.size_kb ? `${f.size_kb} KB` : '-'}</td>
                  <td style={{ padding:'12px 16px', color:'#94a3b8' }}>{f.uploaded_by || '-'}</td>
                  <td style={{ padding:'12px 16px', color:'#64748b', fontSize:'12px' }}>
                    {f.created_at ? new Date(f.created_at).toLocaleDateString() : '-'}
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
```

---

## 🧪 Day 12 Verification

```bash
cd frontend && npm run dev
```

| Step | URL | What to Verify |
|---|---|---|
| 1 | `/hunt` | NLP query chips work; results render as timeline events |
| 2 | `/users/101` | True Positive / False Positive buttons appear below charts |
| 3 | `/heatmap` | Department tiles show color-coded scores; Refresh button calls API |
| 4 | `/assets` | Asset table renders; Add Asset form creates entries |
| 5 | `/alerts` | Alert cards render; Acknowledge removes card from list |
| 6 | `/audit` | Audit table shows logs; Download CSV/PDF buttons open URLs |
| 7 | `/storage` | File list renders with Download buttons |

---

## 🏁 Day 12 Deliverables Checklist

| Track | Component | Acceptance Criteria |
|:---:|---|---|
| **M** | `Hunt.jsx` | NLP query bar + chips → timeline results from `/hunt/query` |
| **M** | `UserProfile.jsx` (updated) | Feedback buttons call `/anomaly/feedback` and show confirmation |
| **K** | `Heatmap.jsx` | Color-coded department tiles + Refresh Cache button |
| **K** | `Assets.jsx` | Asset table + Add Asset form → POST to `/assets` |
| **H** | `Alerts.jsx` | Alert cards auto-refresh every 15s; Acknowledge removes card |
| **H** | `Audit.jsx` | Read-only audit table with actor filter + CSV/PDF download |
| **H** | `Storage.jsx` | File list with presigned download links |
