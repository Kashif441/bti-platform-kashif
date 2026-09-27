import { useCallback, useEffect, useState } from 'react';
import Sidebar from '../components/layout/Sidebar';
import api from '../api/client';
import AlertCard from '../components/AlertCard';

const POLL_MS = 15000;
const BASE_DEPARTMENTS = ['Finance', 'HR', 'Development'];

export default function Alerts() {
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState('');
  const [department, setDepartment] = useState('');
  const [departments, setDepartments] = useState(BASE_DEPARTMENTS);
  const [actingAs, setActingAs] = useState(() => {
    try { return localStorage.getItem('bti_user_id') || ''; } catch { return ''; }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/alerts', { params: { status: status || undefined, department: department || undefined } });
      setAlerts(data.items);
      setDepartments((prev) => Array.from(new Set([...prev, ...data.items.map((a) => a.department).filter(Boolean)])));
      setError(null);
      setUpdatedAt(new Date());
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Could not load alerts');
    } finally {
      setLoading(false);
    }
  }, [status, department]);

  useEffect(() => {
    setLoading(true);
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function acknowledge(alertId, note) {
    const trimmed = actingAs.trim();
    const userId = trimmed ? Number(trimmed) : null;
    if (trimmed && !Number.isInteger(userId)) throw new Error("'Acting as' must be a numeric user ID");
    await api.post(`/alerts/${alertId}/acknowledge`, { note: note || null, acknowledged_by: userId });
    await load();
  }

  function saveActingAs(value) {
    setActingAs(value);
    try { localStorage.setItem('bti_user_id', value); } catch { /* storage unavailable */ }
  }

  const open = alerts.filter((a) => a.status !== 'acknowledged').length;
  const inputStyle = {
    padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)',
    background: 'var(--bg-900)', color: 'var(--text-primary)', fontSize: '13px',
  };

  return (
    <div className="layout">
      <Sidebar />
      <main className="main-content">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Smart Alert Hub</h2>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
              {open} open alert{open === 1 ? '' : 's'} · auto-refreshes every 15s
              {updatedAt && ` (last update ${updatedAt.toLocaleTimeString()})`}
            </p>
          </div>
          <button onClick={load} className="btn" style={{ background: 'var(--bg-700)', color: 'var(--text-primary)' }}>
            Refresh
          </button>
        </div>

        <div className="card" style={{ marginTop: '1rem', display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
          <label style={{ fontSize: '13px' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)} style={inputStyle}>
              <option value="">All</option>
              <option value="unacknowledged">Unacknowledged</option>
              <option value="escalated">Escalated (Slack sent)</option>
              <option value="acknowledged">Acknowledged</option>
            </select>
          </label>
          <label style={{ fontSize: '13px' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>Department</span>
            <select value={department} onChange={(e) => setDepartment(e.target.value)} style={inputStyle}>
              <option value="">All</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label style={{ fontSize: '13px', marginLeft: 'auto' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>Acknowledging as (user ID)</span>
            <input value={actingAs} onChange={(e) => saveActingAs(e.target.value)} inputMode="numeric" placeholder="e.g. 1" style={{ ...inputStyle, width: '110px' }} />
          </label>
        </div>

        {error && (
          <div role="alert" style={{ marginTop: '1rem', padding: '10px 14px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--risk-critical)', fontSize: '13px' }}>
            {error} — is the backend running at {api.defaults.baseURL}?
          </div>
        )}

        <div style={{ marginTop: '1rem' }}>
          {loading && alerts.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>Loading alerts…</p>
          ) : alerts.length === 0 && !error ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
              No alerts match the current filters.
            </div>
          ) : (
            alerts.map((a) => <AlertCard key={a.id} alert={a} onAcknowledge={acknowledge} />)
          )}
        </div>
      </main>
    </div>
  );
}
