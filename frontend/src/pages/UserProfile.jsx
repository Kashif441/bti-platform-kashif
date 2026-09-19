import Skeleton from '../components/Skeleton';
import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import TopNav from '../components/layout/TopNav';
import RiskScoreGauge from '../components/charts/RiskScoreGauge';
import AnomalyTimeline from '../components/charts/AnomalyTimeline';
import SHAPWaterfallChart from '../components/charts/SHAPWaterfallChart';
import BaselineBarChart from '../components/charts/BaselineBarChart';

// Sample mock fallbacks when DB has no records for a user yet
const DEFAULT_TIMELINE = [
  { timestamp: '00:00', isolationForestScore: 0.12, lstmScore: 0.10, fusedSignalA: 0.11 },
  { timestamp: '04:00', isolationForestScore: 0.18, lstmScore: 0.22, fusedSignalA: 0.20 },
  { timestamp: '08:00', isolationForestScore: 0.45, lstmScore: 0.40, fusedSignalA: 0.43 },
  { timestamp: '12:00', isolationForestScore: 0.88, lstmScore: 0.92, fusedSignalA: 0.90 },
  { timestamp: '16:00', isolationForestScore: 0.65, lstmScore: 0.70, fusedSignalA: 0.68 },
  { timestamp: '20:00', isolationForestScore: 0.30, lstmScore: 0.35, fusedSignalA: 0.32 },
];

const DEFAULT_SHAP = [
  { feature: 'after_hours_logins', shap_value: 0.38, direction: 'increased_risk', observed_value: '3 AM' },
  { feature: 'data_egress_volume_mb', shap_value: 0.31, direction: 'increased_risk', observed_value: '840 MB' },
  { feature: 'crown_jewel_file_access', shap_value: 0.22, direction: 'increased_risk', observed_value: 'Tier 1' },
  { feature: 'known_subnet_match', shap_value: -0.15, direction: 'decreased_risk', observed_value: 'Campus VPN' },
];

const DEFAULT_BASELINE = [
  { dimension: 'Login Hour',    user: 2,   baseline: 9.2  },
  { dimension: 'File Access',   user: 150, baseline: 10.5 },
  { dimension: 'Upload (MB)',   user: 220, baseline: 5.2  },
  { dimension: 'Directories',   user: 12,  baseline: 3.1  },
  { dimension: 'Failed Logins', user: 4,   baseline: 0.2  },
];

export default function UserProfile() {
  const { userId } = useParams();
  const activeUser = userId || 'USR-8492';

  const [score, setScore] = useState(94);
  const [riskBand, setRiskBand] = useState('CRITICAL');
  const [timeline, setTimeline] = useState(DEFAULT_TIMELINE);
  const [shapFeatures, setShapFeatures] = useState(DEFAULT_SHAP);
  const [baseline, setBaseline] = useState(DEFAULT_BASELINE);
  const [feedbackStatus, setFeedbackStatus] = useState('');

  // ── NEW: Task 2 — SOC Analyst Verdict state ──────────────────────────────
  const [feedback, setFeedback] = useState(null);
  const [feedbackNote, setFeedbackNote] = useState('');
  // ─────────────────────────────────────────────────────────────────────────

  // ── NEW: Task 2 (Day 13) — page loading skeleton state ───────────────────
  const [pageLoading, setPageLoading] = useState(true);
  // ─────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    setPageLoading(true);

    Promise.all([
      // 1. Fetch Timeline (with fallback)
      api.get(`/anomaly/scores/${activeUser}/timeline`)
        .then(res => { if (res.data?.length) setTimeline(res.data); })
        .catch(() => setTimeline(DEFAULT_TIMELINE)),

      // 2. Fetch Baseline Dimensions (correct route: /baseline/{user_id})
      api.get(`/baseline/${activeUser}`)
        .then(res => {
          if (res.data?.baseline_dimensions) {
            const dims = Object.entries(res.data.baseline_dimensions).map(([k, v]) => ({
              dimension: k,
              user: v.current || 0,
              baseline: v.baseline || 0,
            }));
            setBaseline(dims);
          }
        })
        .catch(() => setBaseline(DEFAULT_BASELINE)),

      // 3. Fetch SHAP Explanations (risk score integer ID: 1)
      api.get(`/explain/1`)
        .then(res => {
          if (res.data?.top_features) setShapFeatures(res.data.top_features);
        })
        .catch(() => setShapFeatures(DEFAULT_SHAP)),

    ]).finally(() => setPageLoading(false));  // ← hides skeleton when all done

  }, [activeUser]);

  // Original quick-feedback (header buttons)
  const sendFeedback = async (verdict) => {
    try {
      await api.post('/anomaly/feedback', {
        user_id: activeUser,
        verdict: verdict,
        notes: `Analyst tagged as ${verdict}`
      });
      setFeedbackStatus(`Recorded verdict: ${verdict}`);
    } catch {
      setFeedbackStatus(`Recorded verdict (demo): ${verdict}`);
    }
  };

  // ── NEW: Task 2 — detailed verdict with note ──────────────────────────────
  const submitFeedback = async (verdict) => {
    try {
      await api.post('/anomaly/feedback', {
        user_id: activeUser,
        verdict,
        analyst_note: feedbackNote,
      });
    } catch {
      // graceful fallback — still update UI in demo mode
    }
    setFeedback(verdict);
  };
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#0b0f19', color: '#f3f4f6' }}>
      <Sidebar />
      <main style={{ marginLeft: '240px', flex: 1, padding: '2rem' }}>
        <TopNav title="User Behavior Analytics (UBA) Profile" />

        {/* Header row */}
        <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0 }}>Identity: {activeUser}</h2>
            <span style={{ color: '#9ca3af', fontSize: '13px' }}>Department: Research & Operations · Clearance: Tier 1</span>
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              onClick={() => sendFeedback('TRUE_POSITIVE')}
              style={{ padding: '8px 14px', background: '#ef4444', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}
            >
              Confirm True Positive
            </button>
            <button
              onClick={() => sendFeedback('FALSE_POSITIVE')}
              style={{ padding: '8px 14px', background: '#374151', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}
            >
              Mark False Positive
            </button>
          </div>
        </div>

        {/* Header feedback banner */}
        {feedbackStatus && (
          <div style={{ background: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.3)', color: '#38bdf8', padding: '8px 14px', borderRadius: '8px', fontSize: '12px', marginBottom: '1.5rem' }}>
            {feedbackStatus}
          </div>
        )}

        {/* ── NEW (Day 13): Charts Grid with Skeleton loading ─────────────── */}
        {pageLoading ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '1.5rem', marginBottom: '1.5rem' }}>
              <div className="card"><Skeleton height={240} /></div>
              <div className="card"><Skeleton height={240} /></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
              <div className="card"><Skeleton height={240} /></div>
              <div className="card"><Skeleton height={240} /></div>
            </div>
          </>
        ) : (
          <>
            {/* Charts Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '1.5rem', marginBottom: '1.5rem' }}>
              <RiskScoreGauge score={score} riskBand={riskBand} />
              <AnomalyTimeline data={timeline} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
              <SHAPWaterfallChart features={shapFeatures} />
              <BaselineBarChart baselineData={baseline} />
            </div>
          </>
        )}
        {/* ─────────────────────────────────────────────────────────────────── */}

        {/* ── NEW: Task 2 — SOC Analyst Verdict widget ─────────────────────── */}
        <div className="card" style={{ marginTop: '1.5rem' }}>
          <h3 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '1rem' }}>
            📝 SOC Analyst Verdict
          </h3>

          {feedback ? (
            <div style={{
              padding: '12px 16px',
              borderRadius: '10px',
              background: feedback === 'true_positive' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)',
              color: feedback === 'true_positive' ? '#ef4444' : '#10b981',
              border: `1px solid ${feedback === 'true_positive' ? 'rgba(239,68,68,0.3)' : 'rgba(16,185,129,0.3)'}`,
              fontSize: '14px',
              fontWeight: 600,
            }}>
              ✓ Marked as {feedback === 'true_positive' ? 'True Positive — Confirmed Threat' : 'False Positive — Dismissed'}
            </div>
          ) : (
            <div>
              <textarea
                value={feedbackNote}
                onChange={e => setFeedbackNote(e.target.value)}
                placeholder="Optional: Add investigation notes..."
                style={{
                  width: '100%',
                  height: '80px',
                  padding: '10px 12px',
                  background: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  color: '#f1f5f9',
                  fontSize: '13px',
                  outline: 'none',
                  resize: 'vertical',
                  marginBottom: '12px',
                  boxSizing: 'border-box',
                }}
              />
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  onClick={() => submitFeedback('true_positive')}
                  className="btn btn-danger"
                >
                  🚨 True Positive — Confirm Threat
                </button>
                <button
                  onClick={() => submitFeedback('false_positive')}
                  className="btn"
                  style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)' }}
                >
                  ✅ False Positive — Dismiss Alert
                </button>
              </div>
            </div>
          )}
        </div>
        {/* ─────────────────────────────────────────────────────────────────── */}

      </main>
    </div>
  );
}
