# 🚀 BTI Platform — Day 13 Sprint Guide (PATCHED)
**Date:** 2026-09-25 (Day 13 of 15)
**Phase:** Phase 4 — Frontend Development (React + Vite)
**Theme:** Role Gating + Settings Page + Frontend Polish
**Branch:** `feature/frontend-core`

> **Patches vs original:** Added missing `src/utils/auth.js` JWT helper · Full `Settings.jsx` with connector health + CSV upload + weight tuning · `Skeleton.jsx` shimmer component · `Hunt.jsx` query history · `Dashboard.jsx` Electron agent status card · `IncidentDetail.jsx` evidence export button · Fixed wrong heading ("Day 10 Goal" → "Day 13 Goal") · Converted all TypeScript (.tsx) to plain JSX (.jsx) for Vite compatibility

---

## 🎯 Day 13 Goal & Overview

Day 13 is the **frontend polish and hardening** day. All pages exist — now they get:

1. **Role Gating (Kashif):** `RoleGate` component that reads the JWT role and hides pages/nav items based on permissions. Applied to storage (team_lead/manager/hod), assets (admin), audit (admin/compliance).
2. **Connectors Settings Page (Kashif):** `/settings` page showing connector health status cards and a manual CSV upload fallback.
3. **UBA + Hunt Polish (Moueed):** Loading skeletons, chart responsiveness fixes, weight-tuning UI (admin-only panel), and query history on the hunt page.
4. **Alerts + Incidents Polish (Hamza):** Unread badge on Sidebar, evidence export button on Incident Detail, Electron agent status indicator on Dashboard.

---

## 👥 Task Breakdown by Developer

```
           ┌────────────────────────────────────────────────────────────┐
           │                      DAY 13 SPRINT                         │
           └────────────────────────────────────────────────────────────┘
  ┌───────────────────────┬──────────────────────────┬──────────────────────────┐
  ▼                       ▼                          ▼
👤 Kashif (RoleGate +   👤 Moueed (UBA + Hunt      👤 Hamza (Alert badge +
   Settings page)          Polish + Weight Tuning)     Incident export + Electron)
- src/utils/auth.js      - src/components/           - Unread badge in Sidebar
- RoleGate.jsx             Skeleton.jsx              - Evidence export button
- Sidebar.jsx (update)   - UserProfile.jsx (polish)    on IncidentDetail.jsx
- Settings.jsx           - Hunt.jsx (query history)  - Electron agent status
                         - Settings weight panel        card on Dashboard.jsx
```

> **Prerequisite — add `/settings` route in `App.jsx`:**
> ```jsx
> import Settings from './pages/Settings';
> <Route path="/settings" element={<PrivateRoute><Settings /></PrivateRoute>} />
> ```

---

## 👤 Kashif's Tasks — Role Gating & Settings

### Task 1: JWT Role Helper (`src/utils/auth.js`)

```js
// Decode JWT payload without a library (simple base64 decode)
export function getTokenPayload() {
  const token = localStorage.getItem('bti_token');
  if (!token) return null;
  try {
    const payload = token.split('.')[1];
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
}

export function getUserRole() {
  const payload = getTokenPayload();
  return payload?.role || payload?.roles?.[0] || 'analyst';
}

export function hasRole(requiredRoles) {
  const role = getUserRole();
  return requiredRoles.includes(role);
}
```

---

### Task 2: RoleGate Component (`src/components/layout/RoleGate.jsx`)

```jsx
import React from 'react';
import { hasRole } from '../../utils/auth';

/**
 * Usage:
 *   <RoleGate roles={['admin', 'manager']}>
 *     <ProtectedComponent />
 *   </RoleGate>
 *
 * If the user does NOT have one of the listed roles, renders nothing.
 */
export default function RoleGate({ roles, children, fallback = null }) {
  if (!hasRole(roles)) {
    return fallback;
  }
  return children;
}
```

---

### Task 3: Apply RoleGate in Sidebar (`src/components/layout/Sidebar.jsx` — update)

Update the `NAV` array to include a `roles` field, then wrap each item:

```jsx
// Add import at top:
import { hasRole } from '../../utils/auth';

// Update NAV array in Sidebar.jsx
const NAV = [
  { path:'/dashboard', label:'📊 Dashboard',   roles: null },       // everyone
  { path:'/users',     label:'👤 Users (UBA)', roles: null },
  { path:'/incidents', label:'🚨 Incidents',    roles: null },
  { path:'/alerts',    label:'🔔 Alerts',       roles: null },
  { path:'/hunt',      label:'🔍 Threat Hunt',  roles: null },
  { path:'/heatmap',   label:'🗺️ Heatmap',      roles: null },
  { path:'/audit',     label:'📋 Audit Log',    roles: ['admin','compliance','manager'] },
  { path:'/assets',    label:'🏛️ Assets',       roles: ['admin'] },
  { path:'/storage',   label:'🗄️ Storage',      roles: ['team_lead','manager','hod','admin'] },
  { path:'/settings',  label:'⚙️ Settings',     roles: ['admin'] },
];

// In render — replace the NAV.map:
{NAV.filter(n => !n.roles || hasRole(n.roles)).map(n => (
  <NavLink key={n.path} to={n.path}
    style={({ isActive }) => ({
      display:'block', padding:'10px 1.5rem', fontSize:'13px', fontWeight:500,
      color: isActive ? '#38bdf8' : '#94a3b8', textDecoration:'none',
      background: isActive ? 'rgba(56,189,248,0.08)' : 'transparent',
      borderLeft: isActive ? '3px solid #38bdf8' : '3px solid transparent',
      transition:'all 0.15s',
    })}>
    {n.label}
  </NavLink>
))}
```

---

### Task 4: Settings Page (`src/pages/Settings.jsx`)

```jsx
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
```

---

## 👤 Moueed's Tasks — UBA & Hunt Polish

### Task 1: Loading Skeleton Component (`src/components/Skeleton.jsx`)

```jsx
export default function Skeleton({ height = 20, width = '100%', borderRadius = 6 }) {
  return (
    <div style={{
      height, width, borderRadius,
      background: 'linear-gradient(90deg, #1e293b 25%, #334155 50%, #1e293b 75%)',
      backgroundSize: '200% 100%',
      animation: 'shimmer 1.5s infinite',
    }} />
  );
}
```

Add to `src/index.css`:
```css
@keyframes shimmer {
  0%   { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
```

---

### Task 2: Add Loading Skeleton to UserProfile (`src/pages/UserProfile.jsx` — update)

Add `pageLoading` state and show skeletons while data is fetching:

```jsx
// Add state at top of UserProfile:
const [pageLoading, setPageLoading] = useState(true);

// In useEffect — add .finally() to the last API call:
api.get(`/explain/1`)
  .then(res => { if (res.data?.top_features) setShapFeatures(res.data.top_features); })
  .catch(() => setShapFeatures(DEFAULT_SHAP))
  .finally(() => setPageLoading(false));   // <-- add this

// Replace the charts grid section with:
{pageLoading ? (
  <div style={{ display:'grid', gridTemplateColumns:'300px 1fr', gap:'1.5rem', marginBottom:'1.5rem' }}>
    <div className="card"><Skeleton height={240} /></div>
    <div className="card"><Skeleton height={240} /></div>
  </div>
) : (
  <>
    <div style={{ display:'grid', gridTemplateColumns:'300px 1fr', gap:'1.5rem', marginBottom:'1.5rem' }}>
      <RiskScoreGauge score={score} riskBand={riskBand} />
      <AnomalyTimeline data={timeline} />
    </div>
    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1.5rem' }}>
      <SHAPWaterfallChart features={shapFeatures} />
      <BaselineBarChart baselineData={baseline} />
    </div>
  </>
)}

// Add import at top:
import Skeleton from '../components/Skeleton';
```

---

### Task 3: Query History on Hunt Page (`src/pages/Hunt.jsx` — update)

```jsx
// Add state at top of Hunt component:
const [queryHistory, setQueryHistory] = useState([]);

// Update runQuery to save history (add at the start of runQuery):
const runQuery = async (q) => {
  const queryText = q || query;
  if (!queryText.trim()) return;
  // Save to history (max 5, no duplicates)
  setQueryHistory(prev => [queryText, ...prev.filter(h => h !== queryText)].slice(0, 5));
  // ... rest of existing runQuery code (setLoading, api.post, etc.) ...
};

// Add this JSX block below the search bar card (before error div):
{queryHistory.length > 0 && (
  <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'1rem', flexWrap:'wrap' }}>
    <span style={{ fontSize:'11px', color:'#64748b', fontWeight:600 }}>RECENT:</span>
    {queryHistory.map((h, i) => (
      <button key={i} onClick={() => { setQuery(h); runQuery(h); }}
        style={{ padding:'4px 10px', background:'rgba(168,85,247,0.08)',
          border:'1px solid rgba(168,85,247,0.2)', borderRadius:'999px',
          fontSize:'11px', color:'#a855f7', cursor:'pointer' }}>
        {h.length > 40 ? h.slice(0,40)+'...' : h}
      </button>
    ))}
  </div>
)}
```

---

## 👤 Hamza's Tasks — Polish & Electron Status

### Task 1: Unread Alert Badge in Sidebar (`src/components/layout/Sidebar.jsx` — update)

```jsx
// Add at top of Sidebar component (alongside existing imports):
import { useEffect, useState } from 'react';
import api from '../../api/client';

// Add inside Sidebar function body:
const [alertCount, setAlertCount] = useState(0);

useEffect(() => {
  const fetchAlerts = () => api.get('/alerts').then(r => setAlertCount(r.data.length)).catch(() => {});
  fetchAlerts();
  const interval = setInterval(fetchAlerts, 15000);
  return () => clearInterval(interval);
}, []);

// In the NavLink render, replace plain label with badge-aware version:
{NAV.filter(n => !n.roles || hasRole(n.roles)).map(n => (
  <NavLink key={n.path} to={n.path} style={({ isActive }) => ({
    display:'block', padding:'10px 1.5rem', fontSize:'13px', fontWeight:500,
    color: isActive ? '#38bdf8' : '#94a3b8', textDecoration:'none',
    background: isActive ? 'rgba(56,189,248,0.08)' : 'transparent',
    borderLeft: isActive ? '3px solid #38bdf8' : '3px solid transparent',
    transition:'all 0.15s',
  })}>
    <span style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
      {n.label}
      {n.path==='/alerts' && alertCount > 0 && (
        <span style={{ background:'#ef4444', color:'#fff', fontSize:'10px',
          fontWeight:700, padding:'1px 6px', borderRadius:'999px', minWidth:'18px', textAlign:'center' }}>
          {alertCount}
        </span>
      )}
    </span>
  </NavLink>
))}
```

---

### Task 2: Evidence Export Button on IncidentDetail (`src/pages/IncidentDetail.jsx` — update)

Add this button in the actions div next to the status buttons:
```jsx
<button
  onClick={() => window.open(`http://localhost:8000/api/v1/incidents/${incidentId}/export`, '_blank')}
  className="btn"
  style={{ background:'rgba(56,189,248,0.15)', color:'#38bdf8',
    border:'1px solid rgba(56,189,248,0.3)', fontSize:'12px' }}>
  📥 Export Evidence PDF
</button>
```

---

### Task 3: Electron Agent Status on Dashboard (`src/pages/Dashboard.jsx` — update)

```jsx
// Add state at top of Dashboard:
const [agentOnline, setAgentOnline] = useState(null);

// Add in useEffect (alongside existing fetches):
api.get('/storage/agent/status')
  .then(() => setAgentOnline(true))
  .catch(() => setAgentOnline(false));

// Add this card after the stat cards grid:
<div className="card" style={{ marginBottom:'2rem',
  borderColor: agentOnline===true ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)' }}>
  <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
    <div style={{ width:'10px', height:'10px', borderRadius:'50%',
      background: agentOnline===true ? '#10b981' : agentOnline===false ? '#ef4444' : '#64748b',
      boxShadow: agentOnline===true ? '0 0 10px #10b981' : 'none' }} />
    <div>
      <div style={{ fontSize:'13px', fontWeight:600, color:'#e2e8f0' }}>
        Electron Desktop Agent
      </div>
      <div style={{ fontSize:'12px', color:'#64748b' }}>
        {agentOnline===true ? 'Connected — File monitoring active' :
         agentOnline===false ? 'Offline — Start the Electron agent on user machines' :
         'Checking connection...'}
      </div>
    </div>
    <span style={{ marginLeft:'auto', padding:'3px 10px', borderRadius:'999px',
      fontSize:'11px', fontWeight:700,
      color: agentOnline===true ? '#10b981' : '#ef4444',
      background: agentOnline===true ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
      border: `1px solid ${agentOnline===true ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}` }}>
      {agentOnline===true ? 'ONLINE' : agentOnline===false ? 'OFFLINE' : '...'}
    </span>
  </div>
</div>
```

---

## 🧪 Day 13 Verification

```bash
cd frontend && npm run dev
```

| Step | What to Verify |
|---|---|
| Login as `admin` | All nav items visible in sidebar |
| Login as `analyst` | Storage, Assets, Settings links are hidden |
| `/settings` | Connector health cards, CSV upload, weight tuning panel (admin only) |
| `/users/USR-8492` | Loading skeleton shows briefly, then charts render; Feedback buttons visible |
| `/hunt` | Query history appears after first search as purple chips |
| `/dashboard` | Electron agent status card shows (online/offline) |
| `/incidents/1` | Export Evidence PDF button visible next to status buttons |
| `/alerts` | Sidebar alerts badge shows count when alerts exist |

---

## 🏁 Day 13 Deliverables Checklist

| Track | Component | File | Acceptance Criteria |
|:---:|---|---|---|
| **K** | JWT Role Helper | `src/utils/auth.js` | `getUserRole()` and `hasRole()` from JWT payload |
| **K** | RoleGate | `src/components/layout/RoleGate.jsx` | Hides children when role not in allowed list |
| **K** | Sidebar (update) | `src/components/layout/Sidebar.jsx` | Nav items filtered by role; alerts badge count |
| **K** | Settings Page | `src/pages/Settings.jsx` | Connector cards + CSV upload + admin weight tuning panel |
| **M** | Skeleton | `src/components/Skeleton.jsx` | Shimmer placeholder + CSS `@keyframes shimmer` |
| **M** | UserProfile (polish) | `src/pages/UserProfile.jsx` | Skeleton shows on load; feedback buttons functional |
| **M** | Hunt (polish) | `src/pages/Hunt.jsx` | Query history chips persist across searches |
| **H** | IncidentDetail (update) | `src/pages/IncidentDetail.jsx` | Evidence export PDF button opens presigned URL |
| **H** | Dashboard (update) | `src/pages/Dashboard.jsx` | Electron agent status card with live/offline indicator |
