import React, { useState } from 'react';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import TopNav from '../components/layout/TopNav';

const QUERY_CHIPS = [
  'show users who accessed payroll after midnight',
  'find file downloads above 100MB in the last 7 days',
  'list logins from new devices this week',
  'show after-hours email forwards to external domains',
];

// Mock results for demo/fallback
const MOCK_RESULTS = [
  { timestamp: '2026-09-19T02:14:00Z', user_id: 'USR-8492', event_type: 'File Download', detail: 'payroll_Q3.xlsx — 840 MB via VPN tunnel', risk_score: 88 },
  { timestamp: '2026-09-19T02:31:00Z', user_id: 'USR-8492', event_type: 'Directory Traversal', detail: '/finance/confidential/2026 — 12 subdirectories accessed', risk_score: 76 },
  { timestamp: '2026-09-19T03:05:00Z', user_id: 'USR-1134', event_type: 'Login — New Device', detail: 'iPhone 15 Pro · IP: 41.223.100.12 (Nigeria)', risk_score: 91 },
  { timestamp: '2026-09-19T03:22:00Z', user_id: 'USR-3301', event_type: 'Email Forward', detail: 'To: personal@gmail.com — Subject: Q4 forecast (CONFIDENTIAL)', risk_score: 83 },
];

export default function Hunt() {
  const [query, setQuery]     = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');
  const [searched, setSearched] = useState(false);
  const [queryHistory, setQueryHistory] = useState([]);


  const runQuery = async (q) => {
    const queryText = q || query;
    if (!queryText.trim()) return;
    // Save to history (max 5, no duplicates)
    setQueryHistory(prev =>
     [queryText, ...prev.filter(h => h !== queryText)].slice(0, 5));

    setLoading(true);
    setError('');
    setResults([]);
    setSearched(true);
    try {
      const res = await api.post('/hunt/query', { query: queryText });
      const data = res.data.results || res.data || [];
      setResults(data.length ? data : MOCK_RESULTS);
    } catch {
      // Backend not reachable — show mock data in demo mode
      setResults(MOCK_RESULTS);
      setError('Backend unreachable — showing demo results.');
    } finally {
      setLoading(false);
    }
  };

  const badgeColor = (score) => {
    if (score >= 75) return { background: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)' };
    if (score >= 50) return { background: 'rgba(251,146,60,0.15)', color: '#fb923c', border: '1px solid rgba(251,146,60,0.3)' };
    return { background: 'rgba(250,204,21,0.15)', color: '#facc15', border: '1px solid rgba(250,204,21,0.3)' };
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#0b0f19', color: '#f3f4f6' }}>
      <Sidebar />
      <main style={{ marginLeft: '240px', flex: 1, padding: '2rem' }}>
        <TopNav title="NLP Threat Hunt Console" />

        <h1 style={{ fontSize: '26px', fontWeight: 800, marginBottom: '0.5rem' }}>
          🔍 NLP Threat Hunt Console
        </h1>
        <p style={{ color: '#64748b', fontSize: '13px', marginBottom: '2rem' }}>
          Query behavioral event data using natural language.
        </p>

        {/* Search Bar Card */}
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', gap: '10px' }}>
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && runQuery()}
              placeholder='e.g. "show users who accessed payroll after midnight"'
              style={{
                flex: 1,
                padding: '12px 16px',
                background: '#0f172a',
                border: '1px solid #334155',
                borderRadius: '10px',
                color: '#f1f5f9',
                fontSize: '14px',
                outline: 'none',
              }}
            />
            <button
              onClick={() => runQuery()}
              disabled={loading}
              style={{
                padding: '12px 24px',
                background: loading ? '#1e293b' : 'linear-gradient(135deg, #3b82f6, #6366f1)',
                color: '#fff',
                border: 'none',
                borderRadius: '10px',
                cursor: loading ? 'not-allowed' : 'pointer',
                fontWeight: 700,
                fontSize: '14px',
                minWidth: '100px',
              }}
            >
              {loading ? '⏳ ...' : 'Hunt →'}
            </button>
          </div>

          {/* Query Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '1rem' }}>
            {QUERY_CHIPS.map(chip => (
              <button
                key={chip}
                onClick={() => { setQuery(chip); runQuery(chip); }}
                style={{
                  padding: '5px 12px',
                  background: 'rgba(56,189,248,0.08)',
                  border: '1px solid rgba(56,189,248,0.2)',
                  borderRadius: '999px',
                  fontSize: '12px',
                  color: '#94a3b8',
                  cursor: 'pointer',
                }}
              >
                {chip}
              </button>
            ))}
          </div>
                    {/* Query History chips */}
          {queryHistory.length > 0 && (
            <div style={{ display:'flex', alignItems:'center', gap:'8px',
              marginTop:'0.75rem', flexWrap:'wrap' }}>
              <span style={{ fontSize:'11px', color:'#64748b', fontWeight:600 }}>RECENT:</span>
              {queryHistory.map((h, i) => (
                <button key={i} onClick={() => { setQuery(h); runQuery(h); }}
                  style={{
                    padding:'4px 10px',
                    background:'rgba(168,85,247,0.08)',
                    border:'1px solid rgba(168,85,247,0.2)',
                    borderRadius:'999px',
                    fontSize:'11px', color:'#a855f7', cursor:'pointer',
                  }}>
                  {h.length > 40 ? h.slice(0, 40) + '...' : h}
                </button>
              ))}
            </div>
          )}

        </div>

        {/* Error / Demo banner */}
        {error && (
          <div style={{
            background: 'rgba(251,146,60,0.1)',
            border: '1px solid rgba(251,146,60,0.3)',
            color: '#fb923c',
            padding: '10px 16px',
            borderRadius: '10px',
            marginBottom: '1rem',
            fontSize: '13px',
          }}>
            ⚠️ {error}
          </div>
        )}

        {/* Results Timeline */}
        {results.length > 0 && (
          <div className="card">
            <h2 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>
              🎯 {results.length} Events Found
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {results.map((evt, i) => (
                <div key={i} style={{
                  display: 'flex',
                  gap: '16px',
                  alignItems: 'flex-start',
                  padding: '12px 14px',
                  background: 'rgba(15,23,42,0.6)',
                  border: '1px solid #1e293b',
                  borderRadius: '10px',
                }}>
                  {/* Timestamp */}
                  <div style={{ minWidth: '80px', fontSize: '11px', color: '#64748b', fontWeight: 600, paddingTop: '2px' }}>
                    {evt.timestamp
                      ? new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : `Event ${i + 1}`}
                  </div>

                  {/* Event body */}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '13px', color: '#e2e8f0', fontWeight: 500 }}>
                      {evt.user_id && (
                        <span style={{ color: '#38bdf8' }}>{evt.user_id} · </span>
                      )}
                      {evt.event_type || evt.action || 'Behavioral Event'}
                    </div>
                    {evt.detail && (
                      <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                        {typeof evt.detail === 'string' ? evt.detail : JSON.stringify(evt.detail)}
                      </div>
                    )}
                  </div>

                  {/* Risk Score Badge */}
                  {evt.risk_score && (
                    <div style={{ minWidth: '50px', textAlign: 'right' }}>
                      <span style={{
                        display: 'inline-block',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        ...badgeColor(evt.risk_score),
                      }}>
                        {evt.risk_score}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Empty state */}
        {!searched && !loading && (
          <div style={{
            textAlign: 'center',
            color: '#334155',
            padding: '3rem',
            border: '2px dashed #1e293b',
            borderRadius: '12px',
            fontSize: '14px',
          }}>
            🔎 Run a query or click a chip to see behavioral event results.
          </div>
        )}
      </main>
    </div>
  );
}
