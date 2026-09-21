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
  const [queryHistory, setQueryHistory] = useState([]);

  const runQuery = async (q) => {
    const queryText = q || query;
    if (!queryText.trim()) return;
    setQueryHistory(prev => [queryText, ...prev.filter(h => h !== queryText)].slice(0, 5));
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
