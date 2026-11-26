import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Shield, Activity, Target, Zap, Brain,
  Layers, Lock, ChevronRight, ArrowRight,
  AlertTriangle, Database, GitBranch,
} from 'lucide-react'

/* ── Bubble data ─────────────────────────────────────────────── */
const BUBBLES = [
  { icon: Activity, label: 'AUROC',      value: '0.80', color: '#0891b2', iconBg: 'rgba(8,145,178,.12)',  iconBorder: 'rgba(8,145,178,.25)',  size: 82, style: { top: '9%',   left: '5%'  }, delay: '0s'   },
  { icon: Target,   label: 'MITRE TTPs', value: '40+',  color: '#ea580c', iconBg: 'rgba(234,88,12,.1)',   iconBorder: 'rgba(234,88,12,.2)',   size: 78, style: { top: '8%',   right: '4%' }, delay: '1.1s' },
  { icon: Zap,      label: 'Real-time',  value: 'Live', color: '#16a34a', iconBg: 'rgba(22,163,74,.1)',   iconBorder: 'rgba(22,163,74,.2)',   size: 74, style: { bottom: '16%', left: '6%'  }, delay: '2.2s' },
  { icon: Brain,    label: 'ML Models',  value: '3',    color: '#0f172a', iconBg: 'rgba(15,23,42,.08)',   iconBorder: 'rgba(15,23,42,.15)',   size: 80, style: { bottom: '14%', right: '5%' }, delay: '3.3s' },
]

/* ── Feature card data ───────────────────────────────────────── */
const FEATURES = [
  {
    icon: Activity,
    title: 'Three-Layer ML Detection',
    body:  'XGBoost, LSTM Autoencoder, and Isolation Forest run in sequence. Signals fuse at 0.9 x LSTM + 0.1 x XGB for the final anomaly score.',
    tag: 'AUROC 0.80',
    color: '#0891b2', iconBg: 'rgba(8,145,178,.1)', iconBorder: 'rgba(8,145,178,.2)',
    tagBg: 'rgba(8,145,178,.1)', tagBorder: 'rgba(8,145,178,.2)',
  },
  {
    icon: Target,
    title: 'MITRE ATT&CK Mapping',
    body:  'Every alert maps automatically to enterprise TTPs. Covers credential access, lateral movement, exfiltration and more.',
    tag: 'Enterprise TTPs',
    color: '#ea580c', iconBg: 'rgba(234,88,12,.1)', iconBorder: 'rgba(234,88,12,.2)',
    tagBg: 'rgba(234,88,12,.1)', tagBorder: 'rgba(234,88,12,.2)',
  },
  {
    icon: Layers,
    title: 'Composite Risk Engine',
    body:  'Four signals weighted as 40% ML + 35% baseline + 15% context + 10% asset tier. Sigmoid-scaled into LOW, MEDIUM, HIGH, and CRITICAL bands.',
    tag: '4-Signal Fusion',
    color: '#334155', iconBg: 'rgba(15,23,42,.07)', iconBorder: 'rgba(15,23,42,.12)',
    tagBg: 'rgba(15,23,42,.07)', tagBorder: 'rgba(15,23,42,.12)',
  },
  {
    icon: AlertTriangle,
    title: 'SOC Incident Management',
    body:  'CRITICAL events auto-create incident cases. Analysts triage, assign, and escalate with a full audit trail.',
    tag: 'Auto-escalation',
    color: '#dc2626', iconBg: 'rgba(220,38,38,.08)', iconBorder: 'rgba(220,38,38,.16)',
    tagBg: 'rgba(220,38,38,.08)', tagBorder: 'rgba(220,38,38,.18)',
  },
  {
    icon: Database,
    title: 'Behavioral Baselines',
    body:  '14-day rolling mean and std per metric per user. Nightly recomputed. Deviation from baseline drives Signal B in the risk equation.',
    tag: '14-Day Window',
    color: '#16a34a', iconBg: 'rgba(22,163,74,.1)', iconBorder: 'rgba(22,163,74,.2)',
    tagBg: 'rgba(22,163,74,.1)', tagBorder: 'rgba(22,163,74,.2)',
  },
  {
    icon: Lock,
    title: 'Crown Jewel Asset Registry',
    body:  'Four-tier asset classification (TIER 1 to 4) amplifies risk scores when monitored users interact with high-value resources.',
    tag: 'TIER 1 to 4',
    color: '#ca8a04', iconBg: 'rgba(202,138,4,.1)', iconBorder: 'rgba(202,138,4,.2)',
    tagBg: 'rgba(202,138,4,.1)', tagBorder: 'rgba(202,138,4,.2)',
  },
]

/* ── Risk band data ──────────────────────────────────────────── */
const RISK_BANDS = [
  {
    band: 'Critical', title: 'Immediate Action',
    body: 'Account auto-suspended after 30 minutes if unacknowledged. Incident case opened automatically with full SHAP audit trail.',
    range: 'Score above 0.85',
    bg: '#fef2f2', border: '#fecaca', labelColor: '#dc2626', titleColor: '#dc2626',
    rangeBg: '#fee2e2', rangeBorder: '#fca5a5', rangeColor: '#b91c1c',
  },
  {
    band: 'High', title: 'Analyst Review',
    body: 'Alert dispatched via email, Slack, and dashboard. Requires analyst acknowledgement within SLA window with MITRE TTPs included.',
    range: 'Score 0.65 to 0.85',
    bg: '#fff7ed', border: '#fed7aa', labelColor: '#ea580c', titleColor: '#ea580c',
    rangeBg: '#ffedd5', rangeBorder: '#fdba74', rangeColor: '#c2410c',
  },
  {
    band: 'Medium', title: 'Watch and Monitor',
    body: 'Flagged in the dashboard heatmap. Contributes to the user baseline deviation history. No external alert dispatched.',
    range: 'Score 0.40 to 0.65',
    bg: '#fefce8', border: '#fde047', labelColor: '#ca8a04', titleColor: '#ca8a04',
    rangeBg: '#fef9c3', rangeBorder: '#fde68a', rangeColor: '#a16207',
  },
  {
    band: 'Low', title: 'Normal Behavior',
    body: 'Activity within expected parameters. Score recorded in the audit trail and contributes to ongoing behavioral baseline calculations.',
    range: 'Score below 0.40',
    bg: '#f0fdf4', border: '#bbf7d0', labelColor: '#16a34a', titleColor: '#16a34a',
    rangeBg: '#dcfce7', rangeBorder: '#86efac', rangeColor: '#166534',
  },
]

/* ── Pipeline step data ──────────────────────────────────────── */
const PIPELINE_MODELS = [
  { name: 'XGBoost',          sub: 'Supervised classifier',  score: 'AUROC 0.80' },
  { name: 'LSTM Autoencoder', sub: '10-day temporal window', score: 'AUROC 0.63' },
  { name: 'Isolation Forest', sub: 'Unsupervised baseline',  score: 'AUROC 0.61' },
]
const PIPELINE_SIGNALS = [
  { label: 'Signal B: Baseline',   color: '#0891b2' },
  { label: 'Signal C: Context',    color: '#ca8a04' },
  { label: 'Signal D: Asset Tier', color: '#16a34a' },
]

export default function Landing() {
  const navigate  = useNavigate()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", background: '#fff', color: '#0f172a' }}>

      {/* ── NAV ─────────────────────────────────────────────────── */}
      <nav style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100,
        transition: 'background .2s, box-shadow .2s',
        background: scrolled ? 'rgba(15,23,42,.95)' : 'transparent',
        backdropFilter: scrolled ? 'blur(16px)' : 'none',
        boxShadow: scrolled ? '0 1px 0 rgba(255,255,255,.07)' : 'none',
      }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '14px clamp(16px,4vw,48px)', display: 'flex', alignItems: 'center', gap: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <div style={{ width: 34, height: 34, borderRadius: 10, background: 'linear-gradient(135deg,#1e293b,#0f172a)', border: '1px solid rgba(255,255,255,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Shield size={16} color="#fff" />
            </div>
            <div>
              <div style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 14, fontWeight: 700, color: '#fff' }}>BTI Platform</div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,.35)', marginTop: 1 }}>Behavioral Threat Intelligence</div>
            </div>
          </div>

          <div className="bti-nav-links" style={{ display: 'flex', gap: 24, marginLeft: 'auto' }}>
            {[['#features','Features'],['#pipeline','ML Pipeline'],['#risk','Threat Levels']].map(([href,label]) => (
              <a key={href} href={href} style={{ fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,.65)', textDecoration: 'none' }}
                onMouseEnter={e => e.target.style.color='#fff'}
                onMouseLeave={e => e.target.style.color='rgba(255,255,255,.65)'}
              >{label}</a>
            ))}
          </div>

          <button
            onClick={() => navigate('/login')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 8, background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.22)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', backdropFilter: 'blur(8px)', flexShrink: 0, transition: 'background .15s' }}
          >
            Sign In
            <ArrowRight size={13} />
          </button>
        </div>
      </nav>

      {/* ── HERO ────────────────────────────────────────────────── */}
      <section style={{ background: 'linear-gradient(145deg,#0f172a 0%,#1e293b 55%,#0f172a 100%)', paddingTop: 'calc(80px + env(safe-area-inset-top,0px))', paddingBottom: 80, position: 'relative', overflow: 'hidden' }}>
        {/* dot texture */}
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: 'radial-gradient(rgba(255,255,255,.055) 1px,transparent 1px)', backgroundSize: '28px 28px' }} />

        <div className="bti-hero-grid" style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)', position: 'relative', zIndex: 2, display: 'grid', gridTemplateColumns: '1fr 420px', gap: 60, alignItems: 'center' }}>

          {/* Left: copy */}
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 11, fontWeight: 600, letterSpacing: '.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,.6)', marginBottom: 18 }}>
              <span className="animate-pulse-dot" style={{ width: 6, height: 6, borderRadius: '50%', background: '#16a34a' }} />
              Insider Threat Detection
            </div>

            <h1 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 'clamp(32px,4.5vw,52px)', fontWeight: 800, lineHeight: 1.1, letterSpacing: '-.03em', color: '#fff', textWrap: 'balance', marginBottom: 20 }}>
              Catch threats<br />
              <span style={{ color: 'rgba(255,255,255,.47)' }}>before they become incidents.</span>
            </h1>

            <p style={{ fontSize: 15, lineHeight: 1.7, color: 'rgba(255,255,255,.72)', maxWidth: '48ch', marginBottom: 32 }}>
              Three ML models trained on CERT Insider Threat Dataset v4.2. XGBoost, LSTM, and Isolation Forest fused into a single composite risk score with MITRE ATT&amp;CK mapping and SOC-grade case management, all self-hosted on your infrastructure.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 40 }}>
              <button
                onClick={() => navigate('/login')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 26px', borderRadius: 9, background: '#fff', border: '1px solid rgba(255,255,255,.9)', color: '#0f172a', fontSize: 14, fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 20px rgba(0,0,0,.35)' }}
              >
                <Shield size={14} />
                Sign In to Platform
              </button>
              <a href="#features" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '12px 20px', borderRadius: 9, border: '1px solid rgba(255,255,255,.25)', color: 'rgba(255,255,255,.8)', fontSize: 14, fontWeight: 500, textDecoration: 'none' }}>
                Explore Features
                <ArrowRight size={13} />
              </a>
            </div>

            {/* Stat row */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, borderTop: '1px solid rgba(255,255,255,.12)', paddingTop: 28 }}>
              {[['0.80','XGB AUROC'],['40+','MITRE TTPs'],['13','CERT Features'],['3','ML Models']].map(([v,l]) => (
                <div key={l} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 22, fontWeight: 500, color: '#fff', lineHeight: 1 }}>{v}</span>
                  <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(255,255,255,.5)' }}>{l}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right: orbital */}
          <div className="bti-orbital" style={{ position: 'relative', width: 420, height: 420, flexShrink: 0, margin: '0 auto' }}>

            {/* Static concentric rings */}
            {[156, 256, 356].map((d, i) => (
              <div key={d} style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: d, height: d, borderRadius: '50%', border: `${i === 0 ? 2 : 1.5}px solid rgba(255,255,255,${['.14','.10','.07'][i]})` }} />
            ))}

            {/* Dashed spin ring */}
            <div className="animate-spin-slow" style={{ position: 'absolute', top: '50%', left: '50%', width: 410, height: 410, borderRadius: '50%', border: '1.5px dashed rgba(255,255,255,.07)' }} />

            {/* Pulse rings */}
            <div className="animate-pulse-ring"   style={{ position: 'absolute', top: '50%', left: '50%', width: 196, height: 196, borderRadius: '50%', border: '2.5px solid rgba(255,255,255,.14)' }} />
            <div className="animate-pulse-ring-2" style={{ position: 'absolute', top: '50%', left: '50%', width: 196, height: 196, borderRadius: '50%', border: '2px   solid rgba(255,255,255,.08)' }} />

            {/* Center BTI shield */}
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', zIndex: 10, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: 80, height: 80, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,.08)', border: '1.5px solid rgba(255,255,255,.14)', boxShadow: '0 0 0 10px rgba(255,255,255,.04),0 0 0 22px rgba(255,255,255,.02),0 16px 48px rgba(0,0,0,.4)' }}>
                <div style={{ width: 50, height: 50, borderRadius: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, background: 'linear-gradient(135deg,#1e293b,#0f172a)', boxShadow: '0 4px 16px rgba(15,23,42,.5)' }}>
                  <Shield size={22} color="#fff" />
                  <span style={{ fontSize: 6, fontWeight: 900, letterSpacing: '.18em', color: 'rgba(203,213,225,.8)' }}>BTI</span>
                </div>
              </div>
              <span style={{ fontSize: 9, fontWeight: 500, color: 'rgba(255,255,255,.3)', marginTop: 10 }}>Continuous Monitoring</span>
            </div>

            {/* Floating glass bubbles */}
            {BUBBLES.map(({ icon: Icon, label, value, color, iconBg, iconBorder, size, style, delay }) => (
              <div key={label} className="animate-float" style={{ position: 'absolute', ...style, width: size, height: size, borderRadius: '50%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', background: 'rgba(255,255,255,.88)', border: '1.5px solid rgba(255,255,255,.96)', boxShadow: '0 8px 32px rgba(15,23,42,.18),0 2px 8px rgba(15,23,42,.1),inset 0 1px 0 #fff', animationDelay: delay }}>
                <div style={{ width: 22, height: 22, borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', background: iconBg, border: `1px solid ${iconBorder}`, marginBottom: 3 }}>
                  <Icon size={11} color={color} />
                </div>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 900, fontSize: size > 78 ? 17 : size > 74 ? 15 : 14, color, lineHeight: 1 }}>{value}</span>
                <span style={{ fontSize: 8, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: '#94a3b8', marginTop: 2, lineHeight: 1.2, paddingInline: 4 }}>{label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── STATS STRIP ─────────────────────────────────────────── */}
      <section style={{ background: '#ffffff', padding: '52px 0', borderTop: '1px solid #e2e8f0', borderBottom: '1px solid #e2e8f0' }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)' }}>
          <div className="bti-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 1, background: '#e2e8f0', border: '1px solid #e2e8f0', borderRadius: 16, overflow: 'hidden' }}>
            {[
              ['0.80','AUROC','XGBoost Accuracy','Trained on CERT Insider Threat v4.2'],
              ['40+','TTPs','MITRE ATT&CK Coverage','Enterprise technique classification'],
              ['13','signals','Behavioral Features','Login, file, USB, email, browser'],
              ['4','bands','Risk Classification','LOW, MEDIUM, HIGH, CRITICAL'],
            ].map(([v,unit,label,sub]) => (
              <div key={label} style={{ background: 'rgba(255,255,255,.97)', padding: '28px 24px' }}>
                <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 34, fontWeight: 500, color: '#0f172a', lineHeight: 1 }}>
                  {v}<span style={{ fontSize: 22, color: '#94a3b8' }}>&nbsp;{unit}</span>
                </div>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#64748b', letterSpacing: '.06em', textTransform: 'uppercase', marginTop: 6 }}>{label}</div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }} dangerouslySetInnerHTML={{ __html: sub }} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── FEATURES ────────────────────────────────────────────── */}
      <section id="features" style={{ background: 'linear-gradient(145deg,#f1f5f9 0%,#e8edf5 50%,#e2e8f0 100%)', padding: '80px 0' }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)' }}>
          <SectionLabel>Platform Capabilities</SectionLabel>
          <h2 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 'clamp(26px,3.5vw,38px)', fontWeight: 800, letterSpacing: '-.02em', color: '#0f172a', textWrap: 'balance', marginBottom: 48 }}>
            Everything a SOC team needs.<br />
            <span style={{ color: '#64748b' }}>Nothing it does not.</span>
          </h2>
          <div className="bti-features-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 16 }}>
            {FEATURES.map(f => (
              <div key={f.title} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 24, boxShadow: '0 1px 4px rgba(15,23,42,.05),0 4px 16px rgba(15,23,42,.04)' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: f.iconBg, border: `1px solid ${f.iconBorder}`, marginBottom: 14 }}>
                  <f.icon size={16} color={f.color} />
                </div>
                <h3 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 15, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>{f.title}</h3>
                <p style={{ fontSize: 13, lineHeight: 1.65, color: '#475569' }}>{f.body}</p>
                <span style={{ display: 'inline-block', marginTop: 12, fontSize: 10, fontWeight: 600, letterSpacing: '.07em', textTransform: 'uppercase', padding: '3px 8px', borderRadius: 5, background: f.tagBg, color: f.color, border: `1px solid ${f.tagBorder}`, fontFamily: "'JetBrains Mono',monospace" }}>{f.tag}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── ML PIPELINE ─────────────────────────────────────────── */}
      <section id="pipeline" style={{ background: 'linear-gradient(145deg,#0f172a 0%,#1e293b 55%,#0f172a 100%)', padding: '80px 0', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: 'radial-gradient(rgba(255,255,255,.04) 1px,transparent 1px)', backgroundSize: '28px 28px' }} />
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)', position: 'relative', zIndex: 2 }}>
          <SectionLabel dark>Detection Architecture</SectionLabel>
          <h2 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 'clamp(26px,3.5vw,38px)', fontWeight: 800, letterSpacing: '-.02em', color: '#fff', textWrap: 'balance', marginBottom: 52 }}>
            Three models. <span style={{ color: 'rgba(255,255,255,.35)' }}>One fused signal.</span>
          </h2>

          {/* Pipeline flow — horizontal scroll on small screens */}
          <div style={{ overflowX: 'auto', paddingBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', minWidth: 780 }}>

              {/* Input block */}
              <PipeBlock title="Endpoint Events" sub={'13 CERT features\nhourly heartbeat'} />
              <PipeArrow />

              {/* Three models stacked */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
                {PIPELINE_MODELS.map(m => (
                  <div key={m.name} style={{ background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, padding: '16px 20px', minWidth: 140 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,.85)', marginBottom: 4 }}>{m.name}</div>
                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,.35)', fontFamily: "'JetBrains Mono',monospace" }}>{m.sub}</div>
                    <span style={{ display: 'inline-block', marginTop: 8, fontFamily: "'JetBrains Mono',monospace", fontSize: 13, fontWeight: 600, color: '#0891b2', background: 'rgba(8,145,178,.12)', border: '1px solid rgba(8,145,178,.2)', padding: '2px 7px', borderRadius: 5 }}>{m.score}</span>
                  </div>
                ))}
              </div>
              <PipeArrow />

              {/* Signal A */}
              <div style={{ background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.14)', borderRadius: 12, padding: '16px 20px', minWidth: 130, flexShrink: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,.85)', marginBottom: 4 }}>Signal A</div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,.35)', fontFamily: "'JetBrains Mono',monospace" }}>0.9 x LSTM{'\n'}+ 0.1 x XGB</div>
              </div>
              <PipeArrow />

              {/* Risk engine + B/C/D signals */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
                <div style={{ background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.14)', borderRadius: 12, padding: '16px 20px', minWidth: 148 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,.85)', marginBottom: 4 }}>Risk Engine</div>
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,.35)', fontFamily: "'JetBrains Mono',monospace" }}>0.40A + 0.35B{'\n'}+ 0.15C + 0.10D</div>
                </div>
                {PIPELINE_SIGNALS.map(s => (
                  <div key={s.label} style={{ background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', borderRadius: 8, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, minWidth: 148 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                    <span style={{ fontSize: 10, fontWeight: 600, color: 'rgba(255,255,255,.6)', letterSpacing: '.04em', whiteSpace: 'nowrap' }}>{s.label}</span>
                  </div>
                ))}
              </div>
              <PipeArrow />

              {/* Output */}
              <div style={{ background: 'rgba(220,38,38,.12)', border: '1px solid rgba(220,38,38,.25)', borderRadius: 12, padding: '16px 20px', minWidth: 120, flexShrink: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#fca5a5', marginBottom: 4 }}>CRITICAL Alert</div>
                <div style={{ fontSize: 10, color: 'rgba(252,165,165,.5)', fontFamily: "'JetBrains Mono',monospace" }}>Email, Slack{'\n'}Auto incident case</div>
              </div>
            </div>
          </div>

          {/* SHAP callout */}
          <div style={{ marginTop: 28, padding: '16px 20px', background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', borderRadius: 10, display: 'inline-flex', alignItems: 'center', gap: 12 }}>
            <GitBranch size={16} color="rgba(255,255,255,.4)" />
            <span style={{ fontSize: 12, color: 'rgba(255,255,255,.45)', lineHeight: 1.5 }}>
              Every prediction includes a <strong style={{ color: 'rgba(255,255,255,.65)' }}>SHAP explanation</strong> via TreeExplainer (XGB/IF) and GradientExplainer (LSTM) so analysts understand why a score fired.
            </span>
          </div>
        </div>
      </section>

      {/* ── RISK LEVELS ─────────────────────────────────────────── */}
      <section id="risk" style={{ background: 'linear-gradient(145deg,#f1f5f9 0%,#e8edf5 50%,#e2e8f0 100%)', padding: '80px 0' }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)' }}>
          <SectionLabel>Risk Classification</SectionLabel>
          <h2 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 'clamp(26px,3.5vw,38px)', fontWeight: 800, letterSpacing: '-.02em', color: '#0f172a', textWrap: 'balance', marginBottom: 44 }}>
            Four bands. <span style={{ color: '#64748b' }}>Clear thresholds.</span>
          </h2>
          <div className="bti-risk-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14 }}>
            {RISK_BANDS.map(r => (
              <div key={r.band} style={{ borderRadius: 14, padding: '24px 20px', background: r.bg, border: `1px solid ${r.border}` }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', marginBottom: 10, fontFamily: "'JetBrains Mono',monospace", color: r.labelColor }}>{r.band}</div>
                <h3 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 18, fontWeight: 800, marginBottom: 6, color: r.titleColor }}>{r.title}</h3>
                <p style={{ fontSize: 12, lineHeight: 1.6, color: '#475569' }}>{r.body}</p>
                <span style={{ display: 'inline-block', marginTop: 14, fontFamily: "'JetBrains Mono',monospace", fontSize: 11, fontWeight: 500, padding: '3px 9px', borderRadius: 5, background: r.rangeBg, border: `1px solid ${r.rangeBorder}`, color: r.rangeColor }}>{r.range}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ─────────────────────────────────────────────────── */}
      <section style={{ background: 'linear-gradient(145deg,#0f172a,#1e293b,#0f172a)', padding: '80px 0', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: 'radial-gradient(rgba(255,255,255,.055) 1px,transparent 1px)', backgroundSize: '28px 28px', opacity: .6 }} />
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)', position: 'relative', zIndex: 2 }}>
          <h2 style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 'clamp(28px,4vw,44px)', fontWeight: 800, letterSpacing: '-.03em', color: '#fff', textWrap: 'balance', marginBottom: 16 }}>
            Stop threats <span style={{ color: 'rgba(255,255,255,.45)' }}>before they become breaches.</span>
          </h2>
          <p style={{ fontSize: 15, color: 'rgba(255,255,255,.45)', maxWidth: '50ch', margin: '0 auto 36px', lineHeight: 1.7 }}>
            BTI Platform runs entirely on your infrastructure. No cloud dependency, no third-party data exposure. Deploy with Docker Compose in under an hour.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button
              onClick={() => navigate('/login')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 26px', borderRadius: 9, background: '#fff', border: '1px solid rgba(255,255,255,.9)', color: '#0f172a', fontSize: 14, fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 20px rgba(0,0,0,.35)' }}
            >
              <Shield size={14} />
              Sign In to Platform
            </button>
            <a href="#features" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '12px 20px', borderRadius: 9, border: '1px solid rgba(255,255,255,.22)', color: 'rgba(255,255,255,.75)', fontSize: 14, fontWeight: 500, textDecoration: 'none' }}>
              View Features
            </a>
          </div>
        </div>
      </section>

      {/* ── FOOTER ──────────────────────────────────────────────── */}
      <footer style={{ background: '#0a0f1c', borderTop: '1px solid rgba(255,255,255,.06)', padding: '36px 0' }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 clamp(16px,4vw,48px)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div style={{ width: 28, height: 28, borderRadius: 8, background: 'linear-gradient(135deg,#1e293b,#0f172a)', border: '1px solid rgba(255,255,255,.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Shield size={13} color="#fff" />
            </div>
            <span style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,.6)' }}>BTI Platform</span>
          </div>
          <div style={{ display: 'flex', gap: 20 }}>
            {[['#features','Features'],['#pipeline','ML Pipeline'],['#risk','Threat Levels']].map(([href,label]) => (
              <a key={href} href={href} style={{ fontSize: 12, color: 'rgba(255,255,255,.25)', textDecoration: 'none' }}>{label}</a>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,.38)' }}>Internal Use Only · CERT Insider Threat Dataset v4.2</div>
        </div>
      </footer>

      {/* ── Responsive overrides ─────────────────────────────────── */}
      <style>{`
        @media (max-width: 900px) {
          .bti-hero-grid {
            grid-template-columns: 1fr !important;
            gap: 48px !important;
          }
          .bti-orbital {
            width: 320px !important;
            height: 320px !important;
          }
          .bti-stats-grid    { grid-template-columns: repeat(2,1fr) !important; }
          .bti-features-grid { grid-template-columns: repeat(2,1fr) !important; }
          .bti-risk-grid     { grid-template-columns: repeat(2,1fr) !important; }
        }
        @media (max-width: 640px) {
          .bti-hero-grid {
            padding-top: 8px !important;
          }
          .bti-orbital {
            width: 280px !important;
            height: 280px !important;
          }
          .bti-orbital .animate-float {
            width: 60px !important;
            height: 60px !important;
          }
          .bti-stats-grid    { grid-template-columns: 1fr !important; border-radius: 12px !important; }
          .bti-features-grid { grid-template-columns: 1fr !important; }
          .bti-risk-grid     { grid-template-columns: 1fr !important; }
          .bti-nav-links     { display: none !important; }
        }
      `}</style>
    </div>
  )
}

/* ── Small helper components ─────────────────────────────────── */
function SectionLabel({ children, dark }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, letterSpacing: '.1em', textTransform: 'uppercase', color: dark ? 'rgba(255,255,255,.3)' : '#94a3b8', marginBottom: 12 }}>
      <span style={{ display: 'block', width: 18, height: 1.5, background: dark ? 'rgba(255,255,255,.15)' : '#cbd5e1' }} />
      {children}
    </div>
  )
}

function PipeBlock({ title, sub }) {
  return (
    <div style={{ flexShrink: 0, background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, padding: '16px 20px', minWidth: 120 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,.85)', marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 10, color: 'rgba(255,255,255,.35)', fontFamily: "'JetBrains Mono',monospace", whiteSpace: 'pre-line' }}>{sub}</div>
    </div>
  )
}

function PipeArrow() {
  return (
    <div style={{ flexShrink: 0, width: 32, height: 2, background: 'linear-gradient(90deg,rgba(255,255,255,.15),rgba(255,255,255,.08))', position: 'relative', marginInline: -1 }}>
      <span style={{ position: 'absolute', right: -1, top: '50%', transform: 'translateY(-50%)', borderWidth: 5, borderStyle: 'solid', borderColor: 'transparent transparent transparent rgba(255,255,255,.2)', display: 'block' }} />
    </div>
  )
}
