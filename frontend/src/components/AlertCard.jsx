import { useState } from 'react';

// Small, dependency-free "x minutes ago" formatter (no date-fns in this project).
function timeAgo(isoString) {
  const diffMs = Date.now() - new Date(isoString).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

const SEVERITY_BADGE = {
  critical: 'badge-critical',
  high: 'badge-high',
  medium: 'badge-medium',
  low: 'badge-low',
};

const STATUS_LABEL = {
  unacknowledged: { text: 'Unacknowledged', color: 'var(--risk-high)' },
  escalated: { text: 'Escalated to Slack', color: 'var(--risk-critical)' },
  acknowledged: { text: 'Acknowledged', color: 'var(--risk-low)' },
};

/** Turns shap_values ({name: 0.35}) or the explanation sentence into [{label, percent}]. */
function reasonsFor(alert) {
  if (alert.shap_values && Object.keys(alert.shap_values).length > 0) {
    return Object.entries(alert.shap_values)
      .map(([key, v]) => ({
        label: key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
        percent: Math.round(v * 100),
      }))
      .sort((a, b) => b.percent - a.percent);
  }
  if (!alert.explanation) return [];
  return alert.explanation
    .split(',')
    .map((part) => /^(.*?)\s*\+?(\d+(?:\.\d+)?)\s*%\s*\.?$/.exec(part.trim()))
    .filter(Boolean)
    .map((m) => ({ label: m[1].trim(), percent: Math.round(parseFloat(m[2])) }))
    .sort((a, b) => b.percent - a.percent);
}

export default function AlertCard({ alert, onAcknowledge }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const reasons = reasonsFor(alert);
  const acknowledged = alert.status === 'acknowledged';
  const status = STATUS_LABEL[alert.status] ?? STATUS_LABEL.unacknowledged;

  async function acknowledge() {
    setBusy(true);
    setError(null);
    try {
      await onAcknowledge(alert.id, note.trim());
      setNote('');
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Failed to acknowledge');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card" style={{ marginBottom: '1rem' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
        <span className={`badge ${SEVERITY_BADGE[alert.severity] ?? 'badge-medium'}`}>{alert.severity}</span>
        <span style={{ fontSize: '12px', fontWeight: 700, color: status.color }}>{status.text}</span>
        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Alert #{alert.id}</span>
        <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--text-secondary)' }} title={alert.sent_at}>
          sent {timeAgo(alert.sent_at)}
        </span>
      </header>

      <div style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px' }}>{alert.user_name ?? `User ${alert.user_id}`}</h3>
          <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{alert.department ?? 'Unknown department'}</span>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '28px', fontWeight: 800, lineHeight: 1 }}>
            {Math.round(alert.risk_percent)}
            <span style={{ fontSize: '14px', fontWeight: 400, color: 'var(--text-secondary)' }}> / 100</span>
          </div>
          {alert.probability_p != null && (
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              P(Attack) {Math.round(alert.probability_p * 100)}%
            </div>
          )}
        </div>
      </div>

      <section style={{ marginTop: '14px' }} aria-label="Why was this flagged?">
        <h4 style={{ margin: '0 0 8px', fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
          Why was this flagged? (SHAP)
        </h4>
        {reasons.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {reasons.map((r) => (
              <div key={r.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                  <span>{r.label}</span>
                  <span style={{ color: 'var(--text-secondary)' }}>+{r.percent}%</span>
                </div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'var(--bg-700)' }}>
                  <div style={{ height: '5px', borderRadius: '999px', width: `${Math.min(100, r.percent)}%`, background: 'var(--risk-critical)' }} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>{alert.explanation ?? 'No explanation available.'}</p>
        )}
      </section>

      {alert.slack_sent_at && !acknowledged && (
        <p style={{ marginTop: '12px', fontSize: '12px', color: 'var(--risk-critical)', background: 'rgba(239,68,68,0.1)', padding: '6px 10px', borderRadius: '8px' }}>
          Slack notified {timeAgo(alert.slack_sent_at)}
        </p>
      )}

      <footer style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border)' }}>
        {acknowledged ? (
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--risk-low)' }}>
            Acknowledged {alert.acknowledged_at && timeAgo(alert.acknowledged_at)}
            {alert.acknowledgment_note && (
              <span style={{ color: 'var(--text-secondary)' }}> — &ldquo;{alert.acknowledgment_note}&rdquo;</span>
            )}
          </p>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (e.g. confirmed legitimate)"
              maxLength={2000}
              aria-label="Acknowledgment note"
              style={{
                flex: '1 1 200px', minWidth: 0, padding: '8px 10px', borderRadius: '8px',
                border: '1px solid var(--border)', background: 'var(--bg-900)', color: 'var(--text-primary)', fontSize: '13px',
              }}
            />
            <button onClick={acknowledge} disabled={busy} className="btn btn-primary">
              {busy ? 'Acknowledging…' : 'Acknowledge'}
            </button>
          </div>
        )}
        {error && <p style={{ marginTop: '8px', fontSize: '13px', color: 'var(--risk-critical)' }}>{error}</p>}
      </footer>
    </article>
  );
}
