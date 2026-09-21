import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/client';
import Sidebar from '../components/layout/Sidebar';
import RiskScoreGauge from '../components/charts/RiskScoreGauge';
import AnomalyTimeline from '../components/charts/AnomalyTimeline';
import SHAPWaterfallChart from '../components/charts/SHAPWaterfallChart';
import BaselineBarChart from '../components/charts/BaselineBarChart';
import Skeleton from '../components/Skeleton';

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

  const [feedback, setFeedback] = useState(null);
  const [feedbackNote, setFeedbackNote] = useState('');

  const submitFeedback = async (verdict) => {
    await api.post('/anomaly/feedback', {
      user_id: userId,
      verdict,
      analyst_note: feedbackNote,
    });
    setFeedback(verdict);
  };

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
            {[0,1].map(i => <div key={i} className="card"><Skeleton height={280} /></div>)}
          </div>
        ) : (
          <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:'1.5rem',marginBottom:'1.5rem' }}>
            <AnomalyTimeline data={timelineData} />
            <SHAPWaterfallChart features={explainData?.top_reasons || MOCK_SHAP} />
          </div>
        )}

        {/* Charts Row 2: Baseline Bar Chart — M2 Signal B visualization */}
        <BaselineBarChart baselineData={baselineData} />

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
              ✓ Marked as {feedback==='true_positive' ? 'True Positive — Confirmed Threat' : 'False Positive — Dismissed'}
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
                  🚨 True Positive — Confirm Threat
                </button>
                <button onClick={() => submitFeedback('false_positive')} className="btn"
                  style={{ background:'rgba(16,185,129,0.15)', color:'#10b981',
                    border:'1px solid rgba(16,185,129,0.3)' }}>
                  ✅ False Positive — Dismiss Alert
                </button>
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
