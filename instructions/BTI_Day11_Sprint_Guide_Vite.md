# 🚀 BTI Platform - Day 11 Sprint Guide (PATCHED)
**Date:** 2026-09-23 (Day 11 of 15)
**Phase:** Phase 4 - Frontend Development (React + Vite)
**Theme:** Project Setup + Auth & Session + Executive Threat Dashboard + UBA View + Incident Management
**Branch:** `feature/frontend-core`

> **Stack:** React + Vite (JSX) · Axios · React Router v6 · Recharts · Vanilla CSS
> **Why not Next.js?** FastAPI backend is already a separate service. A pure React SPA is cleaner and avoids duplicating API logic.

---

## ⚡ One-Time Project Bootstrap (All Developers - Do This First)

```bash
npm create vite@latest frontend -- --template react
cd frontend
npm install axios react-router-dom recharts lucide-react
```

### Folder Structure

```
frontend/src/
├── api/client.js              ← Axios + JWT interceptor
├── utils/auth.js              ← JWT role helpers
├── components/
│   ├── layout/Sidebar.jsx
│   ├── layout/TopNav.jsx
│   └── charts/
│       ├── RiskScoreGauge.jsx
│       ├── AnomalyTimeline.jsx
│       ├── SHAPWaterfallChart.jsx
│       └── BaselineBarChart.jsx   ← NEW (M2 baseline comparison)
├── pages/
│   ├── Login.jsx
│   ├── Dashboard.jsx
│   ├── UserProfile.jsx
│   ├── Incidents.jsx
│   └── IncidentDetail.jsx
├── App.jsx
├── main.jsx
└── index.css
```

### Global CSS (`src/index.css`)

```css
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');

:root {
  --bg-900: #0f172a; --bg-800: #1e293b; --bg-700: #334155;
  --text-primary: #f1f5f9; --text-secondary: #94a3b8;
  --accent-blue: #38bdf8; --accent-purple: #a855f7;
  --risk-critical: #ef4444; --risk-high: #f97316;
  --risk-medium: #eab308; --risk-low: #10b981;
  --border: #334155; --radius: 12px; --sidebar-width: 240px;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'Inter', sans-serif; background: var(--bg-900); color: var(--text-primary); min-height: 100vh; }
.card { background: rgba(30,41,59,0.7); border: 1px solid var(--border); border-radius: var(--radius); padding: 1.5rem; backdrop-filter: blur(8px); }
.badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
.badge-critical { background: rgba(239,68,68,0.15);  color: #ef4444; border: 1px solid rgba(239,68,68,0.3); }
.badge-high     { background: rgba(249,115,22,0.15); color: #f97316; border: 1px solid rgba(249,115,22,0.3); }
.badge-medium   { background: rgba(234,179,8,0.15);  color: #eab308; border: 1px solid rgba(234,179,8,0.3); }
.badge-low      { background: rgba(16,185,129,0.15); color: #10b981; border: 1px solid rgba(16,185,129,0.3); }
.btn { padding: 8px 18px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; border: none; transition: opacity 0.2s; }
.btn:hover { opacity: 0.85; }
.btn-danger  { background: rgba(239,68,68,0.2); color: #ef4444; border: 1px solid rgba(239,68,68,0.4); }
.btn-primary { background: #38bdf8; color: #0f172a; }
.layout { display: flex; min-height: 100vh; }
.main-content { margin-left: var(--sidebar-width); flex: 1; padding: 2rem; }
@keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
```

### Axios API Client (`src/api/client.js`)

```js
import axios from 'axios';
const api = axios.create({ baseURL: 'http://localhost:8000/api/v1' });
api.interceptors.request.use(cfg => {
  const token = localStorage.getItem('bti_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});
api.interceptors.response.use(res => res, err => {
  if (err.response?.status === 401) {
    localStorage.removeItem('bti_token');
    window.location.href = '/login';
  }
  return Promise.reject(err);
});
export default api;
```

### App Router (`src/App.jsx`)

```jsx
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UserProfile from './pages/UserProfile';
import Incidents from './pages/Incidents';
import IncidentDetail from './pages/IncidentDetail';

const PrivateRoute = ({ children }) =>
  localStorage.getItem('bti_token') ? children : <Navigate to="/login" replace />;

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login"                 element={<Login />} />
        <Route path="/dashboard"             element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        <Route path="/users/:userId"         element={<PrivateRoute><UserProfile /></PrivateRoute>} />
        <Route path="/incidents"             element={<PrivateRoute><Incidents /></PrivateRoute>} />
        <Route path="/incidents/:incidentId" element={<PrivateRoute><IncidentDetail /></PrivateRoute>} />
        <Route path="*"                      element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
```

---

## 👤 Moueed's Tasks - UBA Page & Visualizations

### Task 1: Risk Score Gauge (`src/components/charts/RiskScoreGauge.jsx`)

```jsx
const COLORS = {
  CRITICAL: { stroke:'#EF4444', textColor:'#ef4444', bg:'rgba(239,68,68,0.1)',  border:'rgba(239,68,68,0.3)'  },
  HIGH:     { stroke:'#F97316', textColor:'#f97316', bg:'rgba(249,115,22,0.1)', border:'rgba(249,115,22,0.3)' },
  MEDIUM:   { stroke:'#EAB308', textColor:'#eab308', bg:'rgba(234,179,8,0.1)',  border:'rgba(234,179,8,0.3)'  },
  LOW:      { stroke:'#10B981', textColor:'#10b981', bg:'rgba(16,185,129,0.1)', border:'rgba(16,185,129,0.3)' },
};
export default function RiskScoreGauge({ score, riskBand }) {
  const c = COLORS[riskBand] || COLORS.LOW;
  const r = 60, circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  return (
    <div style={{ display:'flex',flexDirection:'column',alignItems:'center',padding:'1.5rem',
      borderRadius:'16px',border:`1px solid ${c.border}`,background:c.bg,backdropFilter:'blur(8px)' }}>
      <div style={{ position:'relative',display:'flex',alignItems:'center',justifyContent:'center' }}>
        <svg width="160" height="160" style={{ transform:'rotate(-90deg)' }}>
          <circle cx="80" cy="80" r={r} stroke="#334155" strokeWidth="12" fill="transparent" />
          <circle cx="80" cy="80" r={r} stroke={c.stroke} strokeWidth="12" fill="transparent"
            strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
            style={{ transition:'stroke-dashoffset 1s ease-out' }} />
        </svg>
        <div style={{ position:'absolute',textAlign:'center' }}>
          <div style={{ fontSize:'2.5rem',fontWeight:800,color:'#fff' }}>{score}</div>
          <div style={{ fontSize:'11px',color:'#94a3b8',textTransform:'uppercase',fontWeight:600 }}>Threat Score</div>
        </div>
      </div>
      <div style={{ marginTop:'12px',padding:'4px 14px',borderRadius:'999px',fontSize:'11px',
        fontWeight:700,textTransform:'uppercase',color:c.textColor,border:`1px solid ${c.border}`,background:c.bg }}>
        {riskBand} THREAT LEVEL
      </div>
    </div>
  );
}
```

### Task 2: Anomaly Timeline (`src/components/charts/AnomalyTimeline.jsx`)

```jsx
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
export default function AnomalyTimeline({ data }) {
  return (
    <div className="card">
      <div style={{ display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1rem' }}>
        <h3 style={{ fontSize:'16px',fontWeight:700 }}>Multi-Model Anomaly Trajectory (Signal A)</h3>
        <span style={{ fontSize:'12px',color:'#94a3b8' }}>Threshold: 0.80</span>
      </div>
      <div style={{ height:240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top:10,right:20,left:-20,bottom:0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
            <XAxis dataKey="timestamp" stroke="#94A3B8" fontSize={11} />
            <YAxis domain={[0,1]} stroke="#94A3B8" fontSize={11} />
            <Tooltip contentStyle={{ backgroundColor:'#0F172A',borderColor:'#334155',borderRadius:'8px',color:'#fff' }} />
            <Legend wrapperStyle={{ fontSize:'12px',paddingTop:'10px' }} />
            <Line type="monotone" dataKey="isolationForestScore" name="Isolation Forest" stroke="#38BDF8" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="lstmScore"            name="LSTM Autoencoder"  stroke="#A855F7" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="fusedSignalA"         name="Fused Signal A"    stroke="#EF4444" strokeWidth={3} dot={{ r:3 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
```

### Task 3: SHAP Waterfall Chart (`src/components/charts/SHAPWaterfallChart.jsx`)

```jsx
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from 'recharts';
export default function SHAPWaterfallChart({ features }) {
  const data = features.map(f => ({
    name: f.feature.replace(/_/g,' '), value: f.shap_value,
    direction: f.direction, observed: f.observed_value ?? 'N/A'
  }));
  return (
    <div className="card">
      <h3 style={{ fontSize:'16px',fontWeight:700,marginBottom:'4px' }}>XAI Feature Attribution (SHAP)</h3>
      <p style={{ fontSize:'12px',color:'#94a3b8',marginBottom:'1rem' }}>Ranked features driving the risk score.</p>
      <div style={{ height:240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top:5,right:30,left:40,bottom:5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
            <XAxis type="number" stroke="#94A3B8" fontSize={11} />
            <YAxis dataKey="name" type="category" stroke="#94A3B8" fontSize={11} width={130} />
            <Tooltip
              formatter={(val,name,item) => [`Impact: ${val}`,`Observed: ${item.payload.observed}`]}
              contentStyle={{ backgroundColor:'#0F172A',borderColor:'#334155',borderRadius:'8px',color:'#fff' }}
            />
            <Bar dataKey="value" radius={[0,4,4,0]}>
              {data.map((e,i) => <Cell key={i} fill={e.direction==='increased_risk'?'#EF4444':'#10B981'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
```

### Task 4: Baseline Bar Chart - NEW ✅ (`src/components/charts/BaselineBarChart.jsx`)

> **What is this?** Compares the user's observed behavior against their 14-day peer/personal baseline (Signal B dimensions from M2). This is the "baseline dimensions bar chart" required by the master plan.

```jsx
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';

const MOCK_BASELINE = [
  { dimension: 'Login Hour',     user: 2,   baseline: 9.2  },
  { dimension: 'File Access',    user: 150, baseline: 10.5 },
  { dimension: 'Upload MB',      user: 220, baseline: 5.2  },
  { dimension: 'Directories',    user: 12,  baseline: 3.1  },
  { dimension: 'Failed Logins',  user: 0,   baseline: 0.2  },
];

export default function BaselineBarChart({ baselineData }) {
  const data = baselineData || MOCK_BASELINE;
  return (
    <div className="card">
      <h3 style={{ fontSize:'16px',fontWeight:700,marginBottom:'4px' }}>Behavioral Baseline Deviation (M2)</h3>
      <p style={{ fontSize:'12px',color:'#94a3b8',marginBottom:'1rem' }}>
        User observed behavior vs. 14-day peer baseline (Signal B dimensions).
      </p>
      <div style={{ height:220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top:5,right:20,left:-10,bottom:5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
            <XAxis dataKey="dimension" stroke="#94A3B8" fontSize={10} />
            <YAxis stroke="#94A3B8" fontSize={11} />
            <Tooltip contentStyle={{ backgroundColor:'#0F172A',borderColor:'#334155',borderRadius:'8px',color:'#fff' }} />
            <Legend wrapperStyle={{ fontSize:'12px',paddingTop:'8px' }} />
            <Bar dataKey="baseline" name="14-Day Baseline" fill="#38BDF8" opacity={0.6} radius={[4,4,0,0]} />
            <Bar dataKey="user"     name="Current Session" fill="#EF4444" opacity={0.9} radius={[4,4,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
```

### Task 5: UBA Profile Page (`src/pages/UserProfile.jsx`)

```jsx
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import RiskScoreGauge from '../components/charts/RiskScoreGauge';
import AnomalyTimeline from '../components/charts/AnomalyTimeline';
import SHAPWaterfallChart from '../components/charts/SHAPWaterfallChart';
import BaselineBarChart from '../components/charts/BaselineBarChart';

const MOCK_TIMELINE = [
  { timestamp:'00:00', isolationForestScore:0.12, lstmScore:0.08, fusedSignalA:0.10 },
  { timestamp:'01:00', isolationForestScore:0.15, lstmScore:0.10, fusedSignalA:0.13 },
  { timestamp:'02:00', isolationForestScore:0.92, lstmScore:0.89, fusedSignalA:0.91 },
  { timestamp:'03:00', isolationForestScore:0.88, lstmScore:0.85, fusedSignalA:0.87 },
];
const MOCK_SHAP = [
  { feature:'http_upload_bytes',     shap_value:0.42, direction:'increased_risk', observed_value:'220 MB'       },
  { feature:'file_copy_count',       shap_value:0.28, direction:'increased_risk', observed_value:'35 files'     },
  { feature:'is_after_hours_access', shap_value:0.18, direction:'increased_risk', observed_value:'Yes (2 AM)'  },
  { feature:'is_new_device',         shap_value:0.12, direction:'increased_risk', observed_value:'Yes (New MAC)'},
];

export default function UserProfile() {
  const { userId } = useParams();
  const [explainData, setExplainData]   = useState(null);
  const [timelineData, setTimelineData] = useState(MOCK_TIMELINE);
  const [baselineData, setBaselineData] = useState(null);
  const [pageLoading, setPageLoading]   = useState(true);

  useEffect(() => {
    Promise.all([
      api.get(`/explain/${userId}`).then(r => setExplainData(r.data)).catch(() => {}),
      api.get(`/anomaly/scores/${userId}/timeline`).then(r => {
        if (r.data?.length > 0) setTimelineData(r.data.map(d => ({
          timestamp: new Date(d.event_time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
          isolationForestScore: d.isolation_forest_score || 0,
          lstmScore: d.lstm_score || 0,
          fusedSignalA: d.signal_a || 0,
        })));
      }).catch(() => {}),
      api.get(`/baseline/${userId}/deviation`).then(r => {
        if (r.data?.top_deviating_dimensions) {
          setBaselineData(r.data.top_deviating_dimensions.map(d => ({
            dimension: d.dimension.replace(/avg_/,'').replace(/_/g,' '),
            user: d.observed,
            baseline: d.expected,
          })));
        }
      }).catch(() => {}),
    ]).finally(() => setPageLoading(false));
  }, [userId]);

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        {/* Header */}
        <div style={{ display:'flex',justifyContent:'space-between',alignItems:'center',
          borderBottom:'1px solid #334155',paddingBottom:'1.25rem',marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'28px',fontWeight:800 }}>User Behavior Analysis: {userId}</h1>
            <p style={{ fontSize:'13px',color:'#94a3b8',marginTop:'4px' }}>
              Department: Finance · Role: Senior Accountant · Crown Jewel Clearance: Tier 1
            </p>
          </div>
          <button className="btn btn-danger">🚨 Trigger Automated Suspension</button>
        </div>

        {/* Risk Gauge + AI Narrative */}
        <div style={{ display:'grid',gridTemplateColumns:'1fr 2fr',gap:'1.5rem',marginBottom:'1.5rem' }}>
          <RiskScoreGauge score={97} riskBand="CRITICAL" />
          <div className="card" style={{ display:'flex',flexDirection:'column',justifyContent:'center' }}>
            <h3 style={{ fontSize:'14px',fontWeight:600,color:'#cbd5e1',marginBottom:'8px' }}>
              Executive AI Incident Narrative
            </h3>
            <p style={{ fontSize:'14px',color:'#e2e8f0',lineHeight:1.6,
              background:'rgba(15,23,42,0.8)',padding:'1rem',borderRadius:'8px',border:'1px solid #1e293b' }}>
              {explainData?.plain_language_summary ||
                'User accessed Tier-1 Payroll DB at 2:04 AM from unrecognized device and downloaded 220 MB (20x standard volume). Outbound transfer volume and after-hours access are key contributing factors.'}
            </p>
          </div>
        </div>

        {/* Charts Row 1: Timeline + SHAP */}
        {pageLoading ? (
          <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:'1.5rem',marginBottom:'1.5rem' }}>
            {[0,1].map(i => <div key={i} className="card" style={{
              height:'280px', background:'linear-gradient(90deg,#1e293b 25%,#334155 50%,#1e293b 75%)',
              backgroundSize:'200% 100%',animation:'shimmer 1.5s infinite' }} />)}
          </div>
        ) : (
          <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:'1.5rem',marginBottom:'1.5rem' }}>
            <AnomalyTimeline data={timelineData} />
            <SHAPWaterfallChart features={explainData?.top_reasons || MOCK_SHAP} />
          </div>
        )}

        {/* Charts Row 2: Baseline Bar Chart - M2 Signal B visualization */}
        <BaselineBarChart baselineData={baselineData} />

      </div>
    </div>
  );
}
```

---

## 👤 Kashif's Tasks - Auth, Sidebar & Dashboard

### Task 1: Login Page (`src/pages/Login.jsx`)

```jsx
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault(); setLoading(true); setError('');
    try {
      const form = new URLSearchParams();
      form.append('username', username); form.append('password', password);
      const res = await api.post('/auth/login', form,
        { headers:{'Content-Type':'application/x-www-form-urlencoded'} });
      localStorage.setItem('bti_token', res.data.access_token);
      navigate('/dashboard');
    } catch { setError('Invalid credentials. Please try again.'); }
    finally { setLoading(false); }
  };

  return (
    <div style={{ display:'flex',alignItems:'center',justifyContent:'center',minHeight:'100vh' }}>
      <div className="card" style={{ width:'400px' }}>
        <h1 style={{ fontSize:'24px',fontWeight:800,textAlign:'center',marginBottom:'8px' }}>
          🛡 BTI Platform
        </h1>
        <p style={{ color:'#94a3b8',textAlign:'center',marginBottom:'2rem',fontSize:'13px' }}>
          Behavioral Threat Intelligence - Analyst Login
        </p>
        {error && (
          <div style={{ background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.3)',
            color:'#ef4444',padding:'10px 14px',borderRadius:'8px',fontSize:'13px',marginBottom:'1rem' }}>
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom:'1rem' }}>
            <label style={{ fontSize:'13px',color:'#94a3b8',display:'block',marginBottom:'6px' }}>Username</label>
            <input type="text" value={username} onChange={e=>setUsername(e.target.value)}
              placeholder="analyst@bti.local"
              style={{ width:'100%',padding:'10px 12px',background:'#1e293b',border:'1px solid #334155',
                borderRadius:'8px',color:'#f1f5f9',fontSize:'14px',outline:'none' }} />
          </div>
          <div style={{ marginBottom:'1.5rem' }}>
            <label style={{ fontSize:'13px',color:'#94a3b8',display:'block',marginBottom:'6px' }}>Password</label>
            <input type="password" value={password} onChange={e=>setPassword(e.target.value)}
              placeholder="••••••••"
              style={{ width:'100%',padding:'10px 12px',background:'#1e293b',border:'1px solid #334155',
                borderRadius:'8px',color:'#f1f5f9',fontSize:'14px',outline:'none' }} />
          </div>
          <button type="submit" className="btn btn-primary"
            style={{ width:'100%',padding:'12px',fontSize:'14px' }} disabled={loading}>
            {loading ? 'Authenticating...' : 'Sign In →'}
          </button>
        </form>
      </div>
    </div>
  );
}
```

### Task 2: Sidebar (`src/components/layout/Sidebar.jsx`)

```jsx
import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import api from '../../api/client';

const NAV = [
  { path:'/dashboard', label:'📊 Dashboard'   },
  { path:'/users',     label:'👤 Users (UBA)' },
  { path:'/incidents', label:'🚨 Incidents'    },
  { path:'/alerts',    label:'🔔 Alerts'       },
  { path:'/hunt',      label:'🔍 Threat Hunt'  },
  { path:'/heatmap',   label:'🗺️ Heatmap'      },
  { path:'/audit',     label:'📋 Audit Log'    },
  { path:'/assets',    label:'🏛️ Assets'       },
  { path:'/storage',   label:'🗄️ Storage'      },
  { path:'/settings',  label:'⚙️ Settings'     },
];

export default function Sidebar() {
  const [alertCount, setAlertCount] = useState(0);
  useEffect(() => {
    const fetch = () => api.get('/alerts').then(r => setAlertCount(r.data.length)).catch(() => {});
    fetch();
    const iv = setInterval(fetch, 15000);
    return () => clearInterval(iv);
  }, []);

  return (
    <aside style={{ width:'var(--sidebar-width)',background:'#1e293b',borderRight:'1px solid #334155',
      position:'fixed',top:0,left:0,height:'100vh',display:'flex',flexDirection:'column',padding:'1.5rem 0' }}>
      <div style={{ padding:'0 1.5rem 1.5rem',borderBottom:'1px solid #334155' }}>
        <div style={{ fontSize:'18px',fontWeight:800,color:'#38bdf8' }}>🛡 BTI Platform</div>
        <div style={{ fontSize:'11px',color:'#64748b',marginTop:'2px' }}>Threat Intelligence</div>
      </div>
      <nav style={{ flex:1,padding:'1rem 0',overflowY:'auto' }}>
        {NAV.map(n => (
          <NavLink key={n.path} to={n.path}
            style={({ isActive }) => ({
              display:'block',padding:'10px 1.5rem',fontSize:'13px',fontWeight:500,
              color: isActive?'#38bdf8':'#94a3b8',textDecoration:'none',
              background: isActive?'rgba(56,189,248,0.08)':'transparent',
              borderLeft: isActive?'3px solid #38bdf8':'3px solid transparent',
              transition:'all 0.15s',
            })}>
            <span style={{ display:'flex',justifyContent:'space-between',alignItems:'center' }}>
              {n.label}
              {n.path==='/alerts' && alertCount>0 && (
                <span style={{ background:'#ef4444',color:'#fff',fontSize:'10px',fontWeight:700,
                  padding:'1px 6px',borderRadius:'999px',minWidth:'18px',textAlign:'center' }}>
                  {alertCount}
                </span>
              )}
            </span>
          </NavLink>
        ))}
      </nav>
      <div style={{ padding:'1rem 1.5rem',borderTop:'1px solid #334155' }}>
        <button onClick={() => { localStorage.removeItem('bti_token'); window.location.href='/login'; }}
          className="btn" style={{ width:'100%',background:'transparent',color:'#64748b',border:'1px solid #334155',fontSize:'12px' }}>
          Sign Out
        </button>
      </div>
    </aside>
  );
}
```

### Task 3: Executive Dashboard (`src/pages/Dashboard.jsx`) - with Top-5 Users & live MTTD ✅

```jsx
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const getRiskColor = s => s>=75?'#ef4444':s>=50?'#f97316':s>=25?'#eab308':'#10b981';
const MOCK_DEPTS = [['Finance',45],['Engineering',22],['HR',18],['Operations',61],['Legal',31]];

export default function Dashboard() {
  const [depts, setDepts]       = useState([]);
  const [topUsers, setTopUsers] = useState([]);
  const [mttd, setMttd]         = useState(null);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/heatmap/departments').then(r => setDepts(r.data)).catch(() => setDepts([])),
      // Top-5 at-risk users from master plan
      api.get('/risk/scores/top?limit=5').then(r => setTopUsers(r.data)).catch(() => setTopUsers([])),
      // MTTD from incidents (avg time from event to incident creation)
      api.get('/incidents/metrics').then(r => setMttd(r.data?.avg_mttd_seconds)).catch(() => setMttd(null)),
    ]).finally(() => setLoading(false));
  }, []);

  const deptData = depts.length>0 ? depts.map(d=>[d.department,d.avg_risk_score]) : MOCK_DEPTS;

  const STATS = [
    { label:'Total Events Analyzed', value:'124,382', icon:'📡' },
    { label:'High-Risk Users',        value: topUsers.filter(u=>u.risk_band==='high'||u.risk_band==='critical').length || 7, icon:'⚠️' },
    { label:'Mean Time To Detect',    value: mttd ? `${mttd.toFixed(1)}s` : '1.4s', icon:'⚡' },
    { label:'Active Incidents',       value:'3',       icon:'🚨' },
  ];

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        <h1 style={{ fontSize:'26px',fontWeight:800,marginBottom:'0.25rem' }}>Executive Threat Dashboard</h1>
        <p style={{ color:'#64748b',fontSize:'13px',marginBottom:'2rem' }}>Real-time enterprise risk overview</p>

        {/* Stat Cards */}
        <div style={{ display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:'1rem',marginBottom:'2rem' }}>
          {STATS.map(s => (
            <div key={s.label} className="card" style={{ textAlign:'center' }}>
              <div style={{ fontSize:'28px',marginBottom:'6px' }}>{s.icon}</div>
              <div style={{ fontSize:'28px',fontWeight:800,color:'#38bdf8' }}>{s.value}</div>
              <div style={{ fontSize:'12px',color:'#94a3b8',marginTop:'4px' }}>{s.label}</div>
            </div>
          ))}
        </div>

        <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:'1.5rem' }}>
          {/* Department Heatmap */}
          <div className="card">
            <h2 style={{ fontSize:'16px',fontWeight:700,marginBottom:'1rem' }}>Department Risk Overview</h2>
            <div style={{ display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))',gap:'10px' }}>
              {deptData.map(([dept,score]) => (
                <div key={dept} style={{ background:getRiskColor(score)+'20',border:`1px solid ${getRiskColor(score)}40`,
                  borderRadius:'10px',padding:'0.75rem',textAlign:'center' }}>
                  <div style={{ fontSize:'22px',fontWeight:800,color:getRiskColor(score) }}>{Math.round(score)}</div>
                  <div style={{ fontSize:'12px',color:'#cbd5e1',marginTop:'4px' }}>{dept}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Top-5 At-Risk Users - from master plan */}
          <div className="card">
            <h2 style={{ fontSize:'16px',fontWeight:700,marginBottom:'1rem' }}>🔴 Top 5 At-Risk Users</h2>
            {topUsers.length===0 ? (
              // Mock fallback
              [['101','Zara Ahmed','Finance',97,'CRITICAL'],['87','Ali Raza','Engineering',74,'HIGH'],
               ['34','Sara Khan','HR',61,'HIGH'],['56','Omar Bilal','Ops',45,'MEDIUM'],['22','Hina Shah','Legal',31,'MEDIUM']]
              .map(([id,name,dept,score,band]) => (
                <div key={id} style={{ display:'flex',alignItems:'center',gap:'12px',
                  padding:'8px 0',borderBottom:'1px solid #1e293b' }}>
                  <div style={{ fontSize:'18px',fontWeight:800,color:getRiskColor(score),minWidth:'36px' }}>{score}</div>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:'13px',fontWeight:600,color:'#e2e8f0' }}>{name}</div>
                    <div style={{ fontSize:'11px',color:'#64748b' }}>{dept}</div>
                  </div>
                  <span className={`badge badge-${band.toLowerCase()}`}>{band}</span>
                  <Link to={`/users/${id}`} style={{ color:'#38bdf8',fontSize:'12px',textDecoration:'none',fontWeight:600 }}>View →</Link>
                </div>
              ))
            ) : topUsers.map(u => (
              <div key={u.user_id} style={{ display:'flex',alignItems:'center',gap:'12px',
                padding:'8px 0',borderBottom:'1px solid #1e293b' }}>
                <div style={{ fontSize:'18px',fontWeight:800,color:getRiskColor(u.display_score),minWidth:'36px' }}>
                  {u.display_score}
                </div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:'13px',fontWeight:600,color:'#e2e8f0' }}>{u.username || `User ${u.user_id}`}</div>
                  <div style={{ fontSize:'11px',color:'#64748b' }}>{u.department}</div>
                </div>
                <span className={`badge badge-${u.risk_band}`}>{u.risk_band?.toUpperCase()}</span>
                <Link to={`/users/${u.user_id}`} style={{ color:'#38bdf8',fontSize:'12px',textDecoration:'none',fontWeight:600 }}>
                  View →
                </Link>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
```

---

## 👤 Hamza's Tasks - Incident UI (PATCHED)

### Task 1: Incident List (`src/pages/Incidents.jsx`)

```jsx
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';

const STATUS_CLASS = { OPEN:'badge-critical', INVESTIGATING:'badge-high', CLOSED:'badge-low' };

export default function Incidents() {
  const [incidents, setIncidents] = useState([]);
  const [filter, setFilter]       = useState('ALL');
  useEffect(() => {
    api.get('/incidents').then(r => setIncidents(r.data)).catch(() => setIncidents([]));
  }, []);
  const filtered = filter==='ALL' ? incidents : incidents.filter(i=>i.status===filter);
  return (
    <div className="layout"><Sidebar />
      <div className="main-content">
        <h1 style={{ fontSize:'26px',fontWeight:800,marginBottom:'1rem' }}>Incident Cases</h1>
        <div style={{ display:'flex',gap:'8px',marginBottom:'1.5rem' }}>
          {['ALL','OPEN','INVESTIGATING','CLOSED'].map(s => (
            <button key={s} onClick={()=>setFilter(s)} className="btn"
              style={{ background:filter===s?'#38bdf8':'transparent',color:filter===s?'#0f172a':'#94a3b8',
                border:'1px solid #334155',fontSize:'12px',padding:'6px 14px' }}>{s}</button>
          ))}
        </div>
        <div className="card" style={{ padding:0,overflow:'hidden' }}>
          <table style={{ width:'100%',borderCollapse:'collapse',fontSize:'13px' }}>
            <thead><tr style={{ background:'#1e293b' }}>
              {['Case #','User','Severity','Status','Created',''].map(h => (
                <th key={h} style={{ padding:'12px 16px',textAlign:'left',color:'#64748b',fontWeight:600,fontSize:'11px',textTransform:'uppercase' }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {filtered.map((inc,i) => (
                <tr key={inc.id} style={{ borderTop:'1px solid #1e293b',background:i%2===0?'transparent':'rgba(30,41,59,0.3)' }}>
                  <td style={{ padding:'12px 16px',color:'#38bdf8',fontWeight:600 }}>#{inc.id}</td>
                  <td style={{ padding:'12px 16px',color:'#e2e8f0' }}>{inc.user_id||'N/A'}</td>
                  <td style={{ padding:'12px 16px' }}><span className={`badge badge-${(inc.severity||'medium').toLowerCase()}`}>{inc.severity||'MEDIUM'}</span></td>
                  <td style={{ padding:'12px 16px' }}><span className={`badge ${STATUS_CLASS[inc.status]||'badge-medium'}`}>{inc.status}</span></td>
                  <td style={{ padding:'12px 16px',color:'#64748b',fontSize:'12px' }}>{new Date(inc.created_at).toLocaleString()}</td>
                  <td style={{ padding:'12px 16px' }}>
                    <Link to={`/incidents/${inc.id}`} style={{ color:'#38bdf8',textDecoration:'none',fontWeight:600 }}>View →</Link>
                  </td>
                </tr>
              ))}
              {filtered.length===0 && <tr><td colSpan="6" style={{ padding:'2rem',textAlign:'center',color:'#64748b' }}>No incidents found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
```

### Task 2: Incident Detail - PATCHED ✅ (`src/pages/IncidentDetail.jsx`)

> **Patched:** Added risk score display, SHAP explanation section, and investigation notes thread - all missing from original guide.

```jsx
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import SHAPWaterfallChart from '../components/charts/SHAPWaterfallChart';

const MITRE_COLORS = { T1078:'#a855f7', T1005:'#38bdf8', 'T1048.003':'#f97316' };

export default function IncidentDetail() {
  const { incidentId } = useParams();
  const [incident,   setIncident]   = useState(null);
  const [explainData, setExplainData] = useState(null);
  const [notes,      setNotes]      = useState([]);
  const [newNote,    setNewNote]    = useState('');

  useEffect(() => {
    api.get(`/incidents/${incidentId}`).then(r => {
      setIncident(r.data);
      // Fetch SHAP explanation if risk_score_id is available
      if (r.data.triggering_risk_score_id) {
        api.get(`/explain/${r.data.triggering_risk_score_id}`)
          .then(ex => setExplainData(ex.data))
          .catch(() => {});
      }
    }).catch(() => {});
    api.get(`/incidents/${incidentId}/notes`).then(r => setNotes(r.data)).catch(() => setNotes([]));
  }, [incidentId]);

  const updateStatus = async (status) => {
    await api.put(`/incidents/${incidentId}/status`, { status });
    setIncident(prev => ({...prev, status}));
  };

  const submitNote = async () => {
    if (!newNote.trim()) return;
    const res = await api.post(`/incidents/${incidentId}/notes`, { content: newNote });
    setNotes(prev => [...prev, res.data]);
    setNewNote('');
  };

  if (!incident) return <div className="layout"><Sidebar /><div className="main-content" style={{ color:'#64748b' }}>Loading...</div></div>;

  const ttpList = incident.mitre_ttp_ids || ['T1078','T1005','T1048.003'];

  return (
    <div className="layout"><Sidebar />
      <div className="main-content">
        {/* Header */}
        <div style={{ display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'2rem' }}>
          <div>
            <h1 style={{ fontSize:'26px',fontWeight:800 }}>Incident Case #{incidentId}</h1>
            <p style={{ color:'#94a3b8',fontSize:'13px',marginTop:'4px' }}>
              Created: {new Date(incident.created_at).toLocaleString()}
            </p>
          </div>
          <div style={{ display:'flex',gap:'8px',flexWrap:'wrap' }}>
            <button className="btn" onClick={()=>updateStatus('INVESTIGATING')}
              style={{ background:'rgba(249,115,22,0.15)',color:'#f97316',border:'1px solid rgba(249,115,22,0.3)',fontSize:'12px' }}>
              Mark Investigating
            </button>
            <button className="btn" onClick={()=>updateStatus('CLOSED')}
              style={{ background:'rgba(16,185,129,0.15)',color:'#10b981',border:'1px solid rgba(16,185,129,0.3)',fontSize:'12px' }}>
              Close Case
            </button>
            <button className="btn"
              onClick={()=>window.open(`http://localhost:8000/api/v1/incidents/${incidentId}/export`,'_blank')}
              style={{ background:'rgba(56,189,248,0.15)',color:'#38bdf8',border:'1px solid rgba(56,189,248,0.3)',fontSize:'12px' }}>
              📥 Export Evidence PDF
            </button>
          </div>
        </div>

        <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:'1.5rem',marginBottom:'1.5rem' }}>
          {/* Case Details + Risk Score */}
          <div className="card">
            <h2 style={{ fontSize:'15px',fontWeight:700,marginBottom:'1rem' }}>Case Details</h2>
            {[
              ['User ID',          incident.user_id],
              ['Severity',         incident.severity],
              ['Status',           incident.status],
              ['Assigned Analyst', incident.assigned_to || 'Unassigned'],
              ['Risk Score',       incident.display_score ? `${incident.display_score} (${incident.risk_band?.toUpperCase()})` : '-'],
            ].map(([k,v]) => (
              <div key={k} style={{ display:'flex',justifyContent:'space-between',
                padding:'8px 0',borderBottom:'1px solid #1e293b',fontSize:'13px' }}>
                <span style={{ color:'#94a3b8' }}>{k}</span>
                <span style={{ color: k==='Risk Score' ? '#ef4444' : '#e2e8f0',fontWeight:600 }}>{v||'-'}</span>
              </div>
            ))}
          </div>

          {/* MITRE ATT&CK TTPs */}
          <div className="card">
            <h2 style={{ fontSize:'15px',fontWeight:700,marginBottom:'1rem' }}>MITRE ATT&CK TTPs</h2>
            {ttpList.map(ttp => (
              <div key={ttp} style={{ padding:'8px 12px',
                background:'rgba(168,85,247,0.1)',border:'1px solid rgba(168,85,247,0.3)',
                borderRadius:'8px',marginBottom:'8px',fontSize:'13px',color:'#c084fc' }}>
                🎯 {ttp === 'T1078' ? 'T1078 - Valid Accounts' :
                    ttp === 'T1005' ? 'T1005 - Data from Local System' :
                    ttp === 'T1048.003' ? 'T1048.003 - Exfiltration over HTTPS' : ttp}
              </div>
            ))}
          </div>
        </div>

        {/* SHAP Explanation - patched from master plan */}
        {(explainData || incident.triggering_risk_score_id) && (
          <div style={{ marginBottom:'1.5rem' }}>
            <SHAPWaterfallChart features={explainData?.top_reasons || [
              { feature:'http_upload_bytes',     shap_value:0.42, direction:'increased_risk', observed_value:'220 MB' },
              { feature:'file_copy_count',       shap_value:0.28, direction:'increased_risk', observed_value:'35 files' },
              { feature:'is_after_hours_access', shap_value:0.18, direction:'increased_risk', observed_value:'Yes (2 AM)' },
            ]} />
          </div>
        )}

        {/* Investigation Notes Thread - patched from master plan */}
        <div className="card">
          <h2 style={{ fontSize:'15px',fontWeight:700,marginBottom:'1rem' }}>📝 Investigation Notes</h2>
          <div style={{ marginBottom:'1rem',maxHeight:'200px',overflowY:'auto' }}>
            {notes.length===0 ? (
              <div style={{ color:'#64748b',fontSize:'13px',padding:'0.5rem 0' }}>No notes yet.</div>
            ) : notes.map((n,i) => (
              <div key={i} style={{ padding:'10px 12px',background:'rgba(15,23,42,0.6)',
                border:'1px solid #1e293b',borderRadius:'8px',marginBottom:'8px' }}>
                <div style={{ fontSize:'11px',color:'#64748b',marginBottom:'4px' }}>
                  {n.analyst || 'Analyst'} · {n.created_at ? new Date(n.created_at).toLocaleString() : 'Just now'}
                </div>
                <div style={{ fontSize:'13px',color:'#e2e8f0' }}>{n.content}</div>
              </div>
            ))}
          </div>
          <div style={{ display:'flex',gap:'8px' }}>
            <input type="text" value={newNote} onChange={e=>setNewNote(e.target.value)}
              onKeyDown={e=>e.key==='Enter'&&submitNote()}
              placeholder="Add investigation note..."
              style={{ flex:1,padding:'9px 12px',background:'#0f172a',border:'1px solid #334155',
                borderRadius:'8px',color:'#f1f5f9',fontSize:'13px',outline:'none' }} />
            <button onClick={submitNote} className="btn btn-primary" style={{ padding:'9px 18px' }}>
              Add Note
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
```

---

## 🗄️ M9 - Campus Secure Cloud Storage: Where Is It?

> **Question answered:** The Electron agent (M9) is the **"Campus Secure Cloud Storage"** module owned by **Hamza (backend) + Kashif (Electron agent)**. It is NOT a frontend React page - it is a **standalone Electron desktop app** installed on campus computers.

### M9 Architecture Overview

```
Campus Computer (Windows)
├── electron-agent/
│   ├── main.js        ← Electron main process, consent screen UI
│   ├── watcher.js     ← chokidar watches Downloads/Desktop/shared folders
│   ├── uploader.js    ← POSTs file + metadata to FastAPI /storage/backup
│   └── preload.js     ← IPC bridge
│
│   ↓  File detected → POST /api/v1/storage/backup  ↓
│
FastAPI Backend
├── storage.py         ← streams file to AWS S3 / MinIO
├── s3_service.py      ← boto3 upload, list, presigned URL
└── audit_service.py   ← write_audit("user:sara", "file_uploaded", ...)
│
│   ↓  React frontend reads from backend  ↓
│
React Frontend (browser)
└── src/pages/Storage.jsx   ← Role-gated vault browser (team_lead/manager/hod)
```

### M9 in the Sprint Timeline

| Day | What Was Done for M9 |
|---|---|
| **Day 3** (Hamza + Kashif) | S3 bucket provisioned, `s3_service.py` implemented, Electron `main.js` consent screen + `watcher.js` built |
| **Day 8** (Hamza) | `uploader.js` implemented, `/storage/backup` endpoint streaming to S3, role-gating added |
| **Day 12** (Hamza) | `Storage.jsx` React page - vault browser with presigned download links |
| **Day 13** (Hamza) | Electron agent status indicator on Dashboard (`GET /storage/agent/status`) |
| **Day 14** (All) | M9 E2E test: Sara drops file → Electron detects → uploads → Bilal sees it in Storage page → audit log records both events |

### M9 Endpoints Reference

| Method | Endpoint | Role Required | Description |
|---|---|---|---|
| `POST` | `/api/v1/storage/backup` | Electron agent token | Streams file to S3, writes audit log |
| `GET` | `/api/v1/storage/browse` | team_lead/manager/hod | Lists all uploaded files |
| `GET` | `/api/v1/storage/download/{file_id}` | team_lead/manager/hod | Returns presigned S3 URL (300s TTL) |
| `GET` | `/api/v1/storage/audit-log` | admin/compliance | Insert-only storage event log |

> **AWS Credentials:** Stored ONLY in `backend/.env` as `AWS_ACCESS_KEY_ID` etc. **Never** sent to frontend, never in DB, never logged. Use MinIO local container for development.

---

## 🧪 Day 11 Verification

```bash
cd frontend && npm run dev   # Opens at http://localhost:5173
```

| URL | What to Verify |
|---|---|
| `/login` | JWT login → token in localStorage → redirect to /dashboard |
| `/dashboard` | Stat cards, dept tiles, **Top-5 at-risk users table** |
| `/users/101` | Gauge (97 CRITICAL), timeline, SHAP chart, **baseline bar chart** |
| `/incidents` | Table with status filter |
| `/incidents/1` | Case details, **risk score row**, **SHAP section**, **MITRE TTPs**, **notes thread** |

---

## 🏁 Day 11 Deliverables Checklist (PATCHED)

| Track | Component | Acceptance Criteria |
|:---:|---|---|
| **All** | Vite project | `npm run dev` starts at localhost:5173 |
| **All** | `src/api/client.js` | JWT auto-attached; 401 → /login redirect |
| **All** | `src/index.css` | Dark theme tokens + shimmer animation |
| **M** | `RiskScoreGauge.jsx` | Circular SVG gauge with 4-band color |
| **M** | `AnomalyTimeline.jsx` | 3-line Recharts (IF + LSTM + Signal A) |
| **M** | `SHAPWaterfallChart.jsx` | Horizontal bar chart, red/green cells |
| **M** | `BaselineBarChart.jsx` ✅ NEW | M2 signal B visualization: user vs baseline bars |
| **M** | `UserProfile.jsx` | Gauge + narrative + all 3 charts (timeline, SHAP, baseline) |
| **K** | `Login.jsx` | JWT form → stores token → /dashboard redirect |
| **K** | `Sidebar.jsx` | Dark sidebar + alerts badge count |
| **K** | `Dashboard.jsx` | 4 stat cards + dept tiles + **Top-5 At-Risk Users table** ✅ |
| **H** | `Incidents.jsx` | Table with 4-tab status filter |
| **H** | `IncidentDetail.jsx` ✅ PATCHED | MITRE badges + **risk score** + **SHAP section** + **notes thread** + Export PDF btn |
