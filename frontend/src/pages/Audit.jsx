import { Fragment, useCallback, useEffect, useState } from 'react';
import Sidebar from '../components/layout/Sidebar';
import api from '../api/client';

const ENTITY_TYPES = ['user', 'alert', 'incident', 'risk_score', 'risk_weights', 'storage', 'audit_log'];
const PAGE_SIZE = 25;
const EMPTY_FILTERS = { entity_type: '', entity_id: '', from: '', to: '' };

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function Audit() {
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [exporting, setExporting] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/audit', { params: { ...applied, page, page_size: PAGE_SIZE } });
      setData(data);
      setError(null);
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Could not load audit log');
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => { load(); }, [load]);

  function apply(e) {
    e.preventDefault();
    setPage(1);
    setApplied(draft);
  }

  function reset() {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
  }

  async function exportAs(format) {
    setExporting(format);
    try {
      const res = await api.get('/audit/export', { params: { ...applied, format }, responseType: 'blob' });
      const match = /filename="?([^";]+)"?/.exec(res.headers['content-disposition'] || '');
      downloadBlob(res.data, match?.[1] || `audit_export.${format}`);
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Export failed');
    } finally {
      setExporting(null);
    }
  }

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
            <h2 style={{ margin: 0 }}>Audit &amp; Compliance Log</h2>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
              Read-only, insert-only record of every system decision.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={() => exportAs('csv')} disabled={exporting !== null} className="btn" style={{ background: 'var(--bg-700)', color: 'var(--text-primary)' }}>
              {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
            </button>
            <button onClick={() => exportAs('pdf')} disabled={exporting !== null} className="btn btn-primary">
              {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
            </button>
          </div>
        </div>

        <form onSubmit={apply} className="card" style={{ marginTop: '1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px' }}>
          <label style={{ fontSize: '13px' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>Entity type</span>
            <select style={inputStyle} value={draft.entity_type} onChange={(e) => setDraft({ ...draft, entity_type: e.target.value })}>
              <option value="">All</option>
              {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label style={{ fontSize: '13px' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>Entity ID</span>
            <input style={{ ...inputStyle, width: '100px' }} value={draft.entity_id} onChange={(e) => setDraft({ ...draft, entity_id: e.target.value })} />
          </label>
          <label style={{ fontSize: '13px' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>From</span>
            <input type="date" style={inputStyle} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
          </label>
          <label style={{ fontSize: '13px' }}>
            <span style={{ display: 'block', marginBottom: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>To</span>
            <input type="date" style={inputStyle} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
          </label>
          <button type="submit" className="btn btn-primary">Apply</button>
          <button type="button" onClick={reset} className="btn" style={{ background: 'var(--bg-700)', color: 'var(--text-primary)' }}>Reset</button>
        </form>

        {error && (
          <div role="alert" style={{ marginTop: '1rem', padding: '10px 14px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--risk-critical)', fontSize: '13px' }}>
            {error}
          </div>
        )}

        <div className="card" style={{ marginTop: '1rem', padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: '720px', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                <th style={{ padding: '10px 14px' }}>ID</th>
                <th style={{ padding: '10px 14px' }}>Time (local)</th>
                <th style={{ padding: '10px 14px' }}>Actor</th>
                <th style={{ padding: '10px 14px' }}>Action</th>
                <th style={{ padding: '10px 14px' }}>Entity</th>
                <th style={{ padding: '10px 14px' }}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr><td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>Loading…</td></tr>
              ) : data && data.items.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>No audit records match the filters.</td></tr>
              ) : (
                data?.items.map((row) => (
                  <Fragment key={row.id}>
                    <tr style={{ borderTop: '1px solid var(--border)' }}>
                      <td style={{ padding: '10px 14px', fontFamily: 'monospace', fontSize: '12px' }}>{row.id}</td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>{new Date(row.created_at).toLocaleString()}</td>
                      <td style={{ padding: '10px 14px' }}>{row.actor}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span className="badge" style={{ background: 'var(--bg-700)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}>{row.action}</span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>{row.entity_type}{row.entity_id ? ` #${row.entity_id}` : ''}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <button onClick={() => setExpanded(expanded === row.id ? null : row.id)} style={{ background: 'none', border: 'none', color: 'var(--accent-blue)', cursor: 'pointer', fontSize: '13px', padding: 0 }}>
                          {expanded === row.id ? 'Hide' : 'View'}
                        </button>
                      </td>
                    </tr>
                    {expanded === row.id && (
                      <tr style={{ background: 'var(--bg-800)' }}>
                        <td colSpan={6} style={{ padding: '10px 14px' }}>
                          <pre style={{ margin: 0, overflowX: 'auto', fontSize: '12px' }}>{JSON.stringify(row.detail ?? {}, null, 2)}</pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>

        {data && (
          <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--text-secondary)' }}>
            <span>{data.total} record{data.total === 1 ? '' : 's'}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn" style={{ background: 'var(--bg-700)', color: 'var(--text-primary)', opacity: page <= 1 ? 0.5 : 1 }}>Prev</button>
              <span>Page {data.page} of {data.pages}</span>
              <button disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="btn" style={{ background: 'var(--bg-700)', color: 'var(--text-primary)', opacity: page >= data.pages ? 0.5 : 1 }}>Next</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
