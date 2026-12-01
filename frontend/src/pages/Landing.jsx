import { useState, useRef, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Shield, ArrowRight, Check, Activity, Layers, Target, Server,
  ChevronRight, Clock, User, Flag, AlertTriangle, Lock, X, Menu,
} from 'lucide-react'
import './landing.css'

/* ── Sample alert data ─────────────────────────────────────────── */
const ALERTS = [
  { id: 'JTM0223', department: 'Engineering', score: '0.91', severity: 'Critical', technique: 'T1052.001', name: 'Exfiltration over USB' },
  { id: 'RKB0871', department: 'Finance',     score: '0.78', severity: 'High',     technique: 'T1567',     name: 'Exfil. to web service' },
  { id: 'LMN1140', department: 'IT Admin',    score: '0.69', severity: 'High',     technique: 'T1078',     name: 'Valid accounts' },
  { id: 'DHP0412', department: 'Sales',       score: '0.52', severity: 'Medium',   technique: 'T1005',     name: 'Data from local system' },
  { id: 'ACW0950', department: 'HR',          score: '0.21', severity: 'Low',      technique: '—',         name: 'No match' },
]

const RISK_LEVELS = [
  { severity: 'Low',      range: 'Score 0.00 to 0.40', title: 'Low Risk',      text: 'Consistent with expected patterns and no notable anomalies detected.',                              action: 'Continue normal operations' },
  { severity: 'Medium',   range: 'Score 0.40 to 0.65', title: 'Medium Risk',   text: 'Some unusual activity detected and worth closer observation.',                                       action: 'Keep under observation' },
  { severity: 'High',     range: 'Score 0.65 to 0.85', title: 'High Risk',     text: 'Elevated risk with multiple indicators. Requires analyst review.',                                   action: 'Investigate and document' },
  { severity: 'Critical', range: 'Score 0.85 to 1.00', title: 'Critical Risk', text: 'Severe risk detected. Immediate response and containment required.',                                 action: 'Take immediate action' },
]

const SHAP_FEATURES = [
  { label: 'USB connects after hours',   value: '+0.31', width: 94 },
  { label: 'Files copied to removable',  value: '+0.22', width: 67 },
  { label: 'Logons outside usual hours', value: '+0.14', width: 43 },
  { label: 'Websites visited',           value: '+0.04', width: 12 },
  { label: 'External emails sent',       value: '−0.03', width: 10, negative: true },
]

const STEPS = [
  { title: 'Endpoint Events', text: '13 CERT features, hourly heartbeat', icon: Server },
  { title: 'ML Models',       text: 'XGBoost: Supervised classifier. LSTM Autoencoder: 10-day temporal window. Isolation Forest: Unsupervised baseline.', icon: Activity },
  { title: 'Signal A',        text: '0.9 x LSTM + 0.1 x XGB', icon: Layers },
  { title: 'Risk Engine',     text: 'Signal B: Baseline. Signal C: Context. Signal D: Asset Tier.', formula: '0.40A + 0.35B + 0.15C + 0.10D', icon: Target },
  { title: 'CRITICAL Alert',  text: 'Email, Slack. Auto incident case.', icon: Shield },
]

/* ── Small helpers ─────────────────────────────────────────────── */
function Eyebrow({ children, style }) {
  return <p className="lp-eyebrow" style={style}>{children}</p>
}

function SeverityPill({ severity }) {
  return (
    <span className={`lp-pill lp-pill-${severity.toLowerCase()}`}>
      <span />{severity}
    </span>
  )
}

function AppWindow({ title, children, badge, className = '', footer }) {
  return (
    <div className={`lp-window ${className}`}>
      <div className="lp-window-chrome">
        <div className="lp-window-dots" aria-hidden="true"><i /><i /><i /></div>
        <span className="lp-window-title">{title}</span>
        {badge && <span className="lp-window-badge">{badge}</span>}
      </div>
      {children}
      {footer && <div className="lp-window-footer">{footer}</div>}
    </div>
  )
}

/* ── Alert table inside product preview ──────────────────────── */
function AlertTable({ onSelect }) {
  return (
    <AppWindow
      title={<><Activity size={15} /> Alerts <span className="lp-title-divider">/</span> <span className="lp-subtle">last 24 hours</span></>}
      badge="Sample data"
      footer={
        <>
          <span><span className="lp-status-dot" /> All models operational</span>
          <span className="lp-mono">Updated 02:14 UTC</span>
        </>
      }
    >
      <div className="lp-alert-summary">
        <div>
          <span className="lp-summary-label">User-days scored</span>
          <strong className="lp-mono">1,284</strong>
        </div>
        <div>
          <span className="lp-summary-label">Flagged for review</span>
          <strong className="lp-mono">04<span className="lp-summary-unit"> / 1,284</span></strong>
        </div>
        <span className="lp-summary-spark" aria-label="Activity trend">
          {Array.from({ length: 20 }).map((_, i) => <i key={i} />)}
        </span>
      </div>
      <table className="lp-alert-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Risk score</th>
            <th>Band</th>
            <th>Technique</th>
            <th className="lp-row-arrow" aria-label="Details" />
          </tr>
        </thead>
        <tbody>
          {ALERTS.map((alert, index) => (
            <tr
              key={alert.id}
              className={index === 0 ? 'lp-critical-row' : ''}
              onClick={() => onSelect(index)}
            >
              <td>
                <button className="lp-user-link" onClick={e => { e.stopPropagation(); onSelect(index) }}>
                  <span className="lp-mono">{alert.id}</span>
                  <span className="lp-department">{alert.department}</span>
                </button>
              </td>
              <td>
                <span className="lp-score lp-mono">{alert.score}</span>
                <span className={`lp-score-track lp-score-${alert.severity.toLowerCase()}`}>
                  <i style={{ width: `${Number(alert.score) * 100}%` }} />
                </span>
              </td>
              <td><SeverityPill severity={alert.severity} /></td>
              <td>
                <span className="lp-technique-id lp-mono">{alert.technique}</span>
                <span className="lp-technique-name">{alert.name}</span>
              </td>
              <td className="lp-row-arrow"><ChevronRight size={14} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </AppWindow>
  )
}

/* ── Product preview (mock app shell) ──────────────────────────── */
function ProductPreview({ onSelect }) {
  return (
    <div className="lp-preview-stage">
      <div className="lp-preview-backdrop" aria-hidden="true" />
      <div className="lp-product-preview">
        <div className="lp-preview-toolbar">
          <span className="lp-preview-brand">
            <Shield size={16} />
            BTI Platform
            <span>/ Overview</span>
          </span>
          <span className="lp-preview-workspace">
            <span className="lp-status-dot" />
            Demo workspace
          </span>
        </div>
        <div className="lp-preview-layout">
          <aside className="lp-preview-sidebar" aria-label="Sample navigation">
            <span className="lp-preview-sidebar-label">WORKSPACE</span>
            <span className="lp-preview-nav-active"><Activity size={16} />Threat overview</span>
            <span><AlertTriangle size={16} />Alerts<span className="lp-mono lp-preview-count">04</span></span>
            <span><Layers size={16} />Cases<span className="lp-mono lp-preview-count">01</span></span>
            <span><User size={16} />User activity</span>
            <span><Target size={16} />MITRE ATT&CK</span>
            <div className="lp-preview-deployment">
              <Server size={16} />
              <span>Self-hosted instance<small>All systems operational</small></span>
            </div>
          </aside>
          <div className="lp-preview-content">
            <div className="lp-preview-page-heading">
              <div>
                <h4>Threat overview</h4>
                <p>A clearer picture of your user activity.</p>
              </div>
              <span><Clock size={13} />Last 24 hours</span>
            </div>
            <AlertTable onSelect={onSelect} />
          </div>
        </div>
      </div>
      <button
        className="lp-preview-insight"
        onClick={() => onSelect(0)}
        aria-label="View the explanation for JTM0223"
      >
        <span className="lp-insight-top">
          <span className="lp-insight-icon"><Activity size={16} /></span>
          Every alert, explained.
          <ArrowRight size={15} />
        </span>
        <span className="lp-insight-signal">
          USB connects after hours<strong className="lp-mono">+0.31</strong>
        </span>
        <span className="lp-insight-bar"><i /></span>
        <span className="lp-insight-foot">
          SHAP contribution to risk<span className="lp-mono">JTM0223</span>
        </span>
      </button>
    </div>
  )
}

/* ── Feature section windows ──────────────────────────────────── */
function ModelChart() {
  return (
    <AppWindow title="Model performance" badge="CERT v4.2">
      <div className="lp-chart-body">
        <div className="lp-chart-subtitle">
          <span>Area under the ROC curve</span>
          <span className="lp-chart-metric lp-mono">AUROC ↑</span>
        </div>
        <div className="lp-model-bars">
          {[{ name: 'XGBoost', value: '0.80' }, { name: 'LSTM Autoencoder', value: '0.63' }, { name: 'Isolation Forest', value: '0.61' }].map((m, i) => (
            <div className="lp-model-item" key={m.name}>
              <div className="lp-model-label"><span>{m.name}</span><strong className="lp-mono">{m.value}</strong></div>
              <div className="lp-model-track"><div style={{ width: `${Number(m.value) * 100}%`, opacity: 1 - i * 0.22 }} /></div>
            </div>
          ))}
        </div>
        <div className="lp-chart-axis"><span>0.00</span><span>0.25</span><span>0.50</span><span>0.75</span><span>1.00</span></div>
        <div className="lp-formula">
          <span className="lp-formula-label">ENSEMBLE SIGNAL</span>
          <code>Signal A = 0.9 × LSTM + 0.1 × XGB</code>
        </div>
      </div>
    </AppWindow>
  )
}

function ShapChart() {
  return (
    <AppWindow
      title={<>Why <span className="lp-mono">JTM0223</span> scored <span className="lp-mono">0.91</span></>}
      badge="SHAP values"
    >
      <div className="lp-chart-body">
        <p className="lp-chart-subtitle">Every signal, with its contribution to risk.</p>
        <div className="lp-shap-chart">
          {SHAP_FEATURES.map((f) => (
            <div className="lp-shap-row" key={f.label}>
              <span className="lp-shap-label">{f.label}</span>
              <div className={`lp-shap-track${f.negative ? ' lp-negative' : ''}`}>
                <span className="lp-shap-zero" />
                <span className="lp-shap-bar" style={{ width: `${f.width * 0.69}%` }} />
              </div>
              <span className={`lp-shap-value lp-mono${f.negative ? ' lp-negative' : ''}`}>{f.value}</span>
            </div>
          ))}
        </div>
        <div className="lp-shap-legend">
          <span><i />Raises risk</span>
          <span><i />Lowers risk</span>
          <span className="lp-mono">0 = baseline</span>
        </div>
      </div>
    </AppWindow>
  )
}

function CaseTimeline() {
  const events = [
    { icon: AlertTriangle, title: <>Critical alert <span className="lp-timeline-score">· score <span className="lp-mono">0.91</span></span></>, time: '02:14', critical: true },
    { icon: Layers,        title: 'Case opened automatically',                   time: '02:14' },
    { icon: User,          title: <>Assigned to analyst <strong>S. Khan</strong></>,             time: '02:31' },
    { icon: Flag,          title: 'Escalated to SOC lead',                        time: '03:05' },
  ]
  return (
    <AppWindow
      title={<>Case <span className="lp-mono">#1042</span><span className="lp-title-divider">·</span><span className="lp-mono">JTM0223</span></>}
      badge={<span className="lp-open-badge"><span />Open</span>}
    >
      <div className="lp-case-meta">
        <span>Case activity</span>
        <span className="lp-mono">18 JUN · UTC</span>
      </div>
      <ol className="lp-timeline">
        {events.map((ev, i) => (
          <li key={i}>
            <span className={`lp-timeline-icon${ev.critical ? ' lp-timeline-critical' : ''}`}>
              <ev.icon size={15} />
            </span>
            <span className="lp-timeline-title">{ev.title}</span>
            <time className="lp-mono">{ev.time}</time>
          </li>
        ))}
      </ol>
      <div className="lp-case-bottom">
        <Shield size={15} />
        <span>From detection to ownership. Nothing lost in the queue.</span>
      </div>
    </AppWindow>
  )
}

/* ── Feature row ──────────────────────────────────────────────── */
function FeatureRow({ eyebrow, title, description, bullets, children, number }) {
  return (
    <div className="lp-feature-row">
      <div className="lp-feature-copy">
        <div className="lp-feature-tag">
          <span className="lp-feature-number">{number}</span>
          <span className="lp-feature-eyebrow-text">{eyebrow}</span>
        </div>
        <h3>{title}</h3>
        <p className="lp-feature-description">{description}</p>
        <ul className="lp-check-list">
          {bullets.map(b => (
            <li key={b}><Check size={15} /><span>{b}</span></li>
          ))}
        </ul>
      </div>
      <div className="lp-feature-visual">{children}</div>
    </div>
  )
}

/* ── Alert detail modal ──────────────────────────────────────── */
function Modal({ title, children, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el?.showModal()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { el?.close(); document.body.style.overflow = prev }
  }, [])
  return (
    <dialog
      ref={ref}
      className="lp-modal"
      onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="lp-modal-header">
        <h3>{title}</h3>
        <button className="lp-icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button>
      </div>
      {children}
    </dialog>
  )
}

/* ── Main landing page ─────────────────────────────────────────── */
export default function Landing() {
  const navigate = useNavigate()
  const [selectedAlert, setSelectedAlert] = useState(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [activeFeature, setActiveFeature] = useState(0)
  const alert = selectedAlert === null ? null : ALERTS[selectedAlert]
  const openSignIn = () => navigate('/login')
  const closeMobileMenu = () => setMobileMenuOpen(false)

  useEffect(() => {
    const diagram = document.querySelector('.lp-arch-diagram')
    if (!diagram) return
    const nodes = [
      diagram.querySelector('.lp-arch-input'),
      ...diagram.querySelectorAll('.lp-arch-model'),
      diagram.querySelector('.lp-arch-signal'),
      diagram.querySelector('.lp-arch-engine'),
      diagram.querySelector('.lp-arch-alert'),
    ].filter(Boolean)
    let i = 0
    const tick = () => {
      nodes.forEach(n => n.classList.remove('lp-arch-active'))
      nodes[i]?.classList.add('lp-arch-active')
      i = (i + 1) % nodes.length
    }
    tick()
    const id = setInterval(tick, 700)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const els = document.querySelectorAll('.lp-reveal')
    const io = new IntersectionObserver(
      entries => entries.forEach(e => {
        if (e.isIntersecting) { e.target.classList.add('lp-revealed'); io.unobserve(e.target) }
      }),
      { threshold: 0.1 }
    )
    els.forEach(el => io.observe(el))
    return () => io.disconnect()
  }, [])


  return (
    <div className="landing-page">

      {/* ── Floating navbar ── */}
      <div className="lp-nav-wrapper">
        <header className="site-header">
          <Link className="lp-logo" to="/" aria-label="BTI Platform home">
            <span className="lp-logo-symbol"><Shield size={21} /></span>
            <span>BTI <span className="lp-logo-light">Platform</span></span>
          </Link>
          <nav aria-label="Main navigation">
            <a href="#product">Features</a>
            <a href="#how-it-works">ML Pipeline</a>
            <a href="#risk-levels">Threat Levels</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="lp-nav-actions">
            <button className="lp-btn lp-btn-primary lp-nav-cta" onClick={openSignIn}>
              Sign In <ArrowRight size={14} />
            </button>
          </div>
          <button
            className="lp-hamburger"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(o => !o)}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="lp-mobile-nav lp-container">
            <nav>
              <a href="#product"      onClick={closeMobileMenu}>Features</a>
              <a href="#how-it-works" onClick={closeMobileMenu}>ML Pipeline</a>
              <a href="#risk-levels"  onClick={closeMobileMenu}>Threat Levels</a>
            </nav>
            <button className="lp-btn lp-btn-primary lp-mobile-signin"
              onClick={() => { closeMobileMenu(); openSignIn() }}>
              Sign In to Platform <ArrowRight size={15} />
            </button>
          </div>
        )}
      </div>

      {/* ── Hero shell ── */}
      <div className="hero-shell">
        <main>
          <section className="lp-hero lp-container" aria-labelledby="hero-heading">
            <div className="lp-hero-copy">
              <div className="lp-hero-pill">
                <span className="lp-hero-pill-dot-wrap">
                  <span className="lp-hero-pill-dot" />
                  <span className="lp-hero-pill-ring" />
                </span>
                Insider Threat Detection · Live
              </div>
              <h1 id="hero-heading">
                Catch threats before<br />
                <span className="lp-hero-underline">they become incidents.</span>
              </h1>
              <p className="lp-hero-description">
                XGBoost, LSTM &amp; Isolation Forest fused into one composite risk score —
                with MITRE ATT&amp;CK mapping and SOC-grade case management.
              </p>
              <div className="lp-hero-actions">
                <button className="lp-btn lp-btn-primary" onClick={openSignIn}>
                  Get Started <ArrowRight size={17} />
                </button>
                <a className="lp-btn lp-btn-outline" href="#product">Explore Features</a>
              </div>
              <div className="lp-hero-checks">
                <span><Check size={15} />Trained on CERT v4.2</span>
                <span><Check size={15} />MITRE ATT&amp;CK mapped</span>
                <span><Check size={15} />Self-hosted</span>
              </div>
            </div>

            <div className="lp-hero-visual">
              <ProductPreview onSelect={setSelectedAlert} />
            </div>
          </section>
        </main>
      </div>

      {/* ── Stats ── */}
      <section className="lp-stats-section" aria-label="Platform at a glance">
        <div className="lp-stats-grid lp-container">
          {[
            { number: '0.80', suffix: 'AUROC',   label: 'XGBoost Accuracy',       sub: 'Trained on CERT Insider Threat v4.2' },
            { number: '40+',  suffix: 'TTPs',    label: 'MITRE ATT&CK Coverage',  sub: 'Enterprise technique classification' },
            { number: '13',   suffix: 'signals', label: 'Behavioral Features',    sub: 'Login, file, USB, email, browser' },
            { number: '4',    suffix: 'bands',   label: 'Risk Classification',    sub: 'LOW, MEDIUM, HIGH, CRITICAL' },
          ].map((s, i) => (
            <div className={`lp-stat lp-reveal lp-reveal-d${i}`} key={s.label}>
              <div className="lp-stat-number lp-mono">{s.number}<span>{s.suffix}</span></div>
              <h4>{s.label}</h4>
              <p>{s.sub}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Product / features ── */}
      <section id="product" className="lp-product-section lp-section lp-container">
        <div className="lp-section-heading lp-reveal">
          <Eyebrow>Platform Capabilities</Eyebrow>
          <h2>Everything a SOC team needs.<br />Nothing it does not.</h2>
        </div>

        <div className="lp-feature-selector lp-reveal lp-reveal-d1">
          <div className="lp-feature-selector-list">
            {[
              { number: '01', eyebrow: 'Detection',         title: 'Three-Layer ML Detection',  description: 'XGBoost, LSTM Autoencoder, and Isolation Forest run in sequence. Signals fuse at 0.9 × LSTM + 0.1 × XGB for the final anomaly score.', tag: 'AUROC 0.80' },
              { number: '02', eyebrow: 'Risk Classification', title: 'Composite Risk Engine',   description: 'Four signals weighted as 40% ML + 35% baseline + 15% context + 10% asset tier. Sigmoid-scaled into LOW, MEDIUM, HIGH, and CRITICAL bands.', tag: '4-Signal Fusion' },
              { number: '03', eyebrow: 'Response',          title: 'SOC Incident Management',   description: 'CRITICAL events auto-create incident cases. Analysts triage, assign, and escalate with a full audit trail.', tag: 'Auto-escalation' },
            ].map((f, i) => (
              <button
                key={i}
                className={`lp-feature-item${activeFeature === i ? ' lp-feature-item-active' : ''}`}
                onClick={() => setActiveFeature(i)}
              >
                <div className="lp-feature-tag">
                  <span className="lp-feature-number">{f.number}</span>
                  <span className="lp-feature-eyebrow-text">{f.eyebrow}</span>
                </div>
                <h3>{f.title}</h3>
                <p className="lp-feature-description">{f.description}</p>
                <span className="lp-feature-badge"><Check size={12} />{f.tag}</span>
                <div className="lp-feature-item-bar" />
              </button>
            ))}
          </div>
          <div className="lp-feature-selector-visual">
            <div key={activeFeature} className="lp-feature-visual-pane">
              {activeFeature === 0 && <ModelChart />}
              {activeFeature === 1 && <ShapChart />}
              {activeFeature === 2 && <CaseTimeline />}
            </div>
          </div>
        </div>

        <div className="lp-support-features lp-reveal lp-reveal-d2">
          {[
            { icon: Activity, title: 'Behavioral Baselines',        body: '14-day rolling mean and std per metric per user. Nightly recomputed. Deviation from baseline drives Signal B in the risk equation.', tag: '14-Day Window' },
            { icon: Target,   title: 'MITRE ATT&CK Mapping',       body: 'Every alert maps automatically to enterprise TTPs. Covers credential access, lateral movement, exfiltration and more.',             tag: 'Enterprise TTPs' },
            { icon: Layers,   title: 'Crown Jewel Asset Registry',  body: 'Four-tier asset classification (TIER 1 to 4) amplifies risk scores when monitored users interact with high-value resources.',       tag: 'TIER 1 to 4' },
          ].map(f => (
            <div key={f.title}>
              <span className="lp-support-icon"><f.icon size={21} /></span>
              <div>
                <h4>{f.title}</h4>
                <p>{f.body}</p>
                <p>{f.tag}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── ML Pipeline ── */}
      <section id="how-it-works" className="lp-section lp-arch-section">
        <div className="lp-container">
          <div className="lp-section-heading lp-reveal" style={{ textAlign: 'left' }}>
            <Eyebrow style={{ color: '#22d3ee', justifyContent: 'flex-start' }}>Detection Architecture</Eyebrow>
            <h2>Three models.<span className="lp-heading-muted"> One fused signal.</span></h2>
          </div>
          <div className="lp-arch-scroll lp-reveal lp-reveal-d1">
            <div className="lp-arch-diagram">
              <div className="lp-arch-node lp-arch-input">
                <strong>Endpoint Events</strong>
                <span className="lp-mono lp-arch-sub">13 CERT features</span>
                <span className="lp-mono lp-arch-sub">hourly heartbeat</span>
              </div>
              <span className="lp-arch-arrow"><ArrowRight size={16} /></span>
              <div className="lp-arch-models-col">
                {[
                  { name: 'XGBoost',          sub: 'Supervised classifier',  auroc: '0.80' },
                  { name: 'LSTM Autoencoder', sub: '10-day temporal window', auroc: '0.63' },
                  { name: 'Isolation Forest', sub: 'Unsupervised baseline',  auroc: '0.61' },
                ].map(m => (
                  <div className="lp-arch-node lp-arch-model" key={m.name}>
                    <strong>{m.name}</strong>
                    <span className="lp-arch-sub">{m.sub}</span>
                    <code className="lp-arch-auroc lp-mono">AUROC {m.auroc}</code>
                  </div>
                ))}
              </div>
              <span className="lp-arch-arrow"><ArrowRight size={16} /></span>
              <div className="lp-arch-node lp-arch-signal">
                <strong>Signal A</strong>
                <code className="lp-mono lp-arch-sub">0.9 × LSTM + 0.1 × XGB</code>
              </div>
              <span className="lp-arch-arrow"><ArrowRight size={16} /></span>
              <div className="lp-arch-node lp-arch-engine">
                <strong>Risk Engine</strong>
                <code className="lp-mono lp-arch-sub">0.40A + 0.35B + 0.15C + 0.10D</code>
                <div className="lp-arch-sigs">
                  <span><i className="lp-dot lp-dot-teal" />Signal B: Baseline</span>
                  <span><i className="lp-dot lp-dot-amber" />Signal C: Context</span>
                  <span><i className="lp-dot lp-dot-green" />Signal D: Asset Tier</span>
                </div>
              </div>
              <span className="lp-arch-arrow"><ArrowRight size={16} /></span>
              <div className="lp-arch-node lp-arch-alert">
                <strong>CRITICAL Alert</strong>
                <span className="lp-arch-sub">Email, Slack</span>
                <span className="lp-arch-sub">Auto incident case</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Risk levels ── */}
      <section id="risk-levels" className="lp-risk-section lp-container">
        <div className="lp-section-heading lp-reveal">
          <Eyebrow>Risk Classification</Eyebrow>
          <h2>Four risk bands. Clear thresholds.</h2>
        </div>
        <div className="lp-risk-scale lp-reveal lp-reveal-d1" role="img" aria-label="Risk scale">
          <div className="lp-scale-segments">
            <span className="lp-scale-low" /><span className="lp-scale-medium" />
            <span className="lp-scale-high" /><span className="lp-scale-critical" />
          </div>
          <div className="lp-scale-ticks">
            <span style={{ left: '0%' }}>0.00</span>
            <span style={{ left: '40%' }}>0.40</span>
            <span style={{ left: '65%' }}>0.65</span>
            <span style={{ left: '85%' }}>0.85</span>
            <span style={{ left: '100%' }}>1.00</span>
          </div>
        </div>
        <div className="lp-risk-grid">
          {RISK_LEVELS.map((r, i) => (
            <div className={`lp-risk-card lp-risk-card-${r.severity.toLowerCase()} lp-reveal lp-reveal-d${i}`} key={r.severity}>
              <SeverityPill severity={r.severity} />
              <span className="lp-risk-range">{r.range}</span>
              <h4>{r.title}</h4>
              <p>{r.text}</p>
              <div className="lp-risk-action"><span />{r.action}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── FAQ ── */}
      <section id="faq" className="lp-faq-section" aria-labelledby="faq-heading">
        <div className="lp-faq-intro lp-reveal">
          <Eyebrow style={{ justifyContent: 'flex-start' }}>A little more context</Eyebrow>
          <h2 id="faq-heading">Good questions.<br /><span className="lp-faq-heading-color">Clear answers.</span></h2>
          <p>A few things worth knowing before you sign in.</p>
        </div>
        <div className="lp-faq-list lp-reveal lp-reveal-d1">
          {[
            { q: 'Does our data leave our network?',           a: 'BTI Platform runs entirely on your infrastructure. No cloud dependency, no third-party data exposure. Deploy with Docker Compose in under an hour.' },
            { q: "How is a user's risk score calculated?",     a: 'Four signals weighted as 40% ML + 35% baseline + 15% context + 10% asset tier. Sigmoid-scaled into LOW, MEDIUM, HIGH, and CRITICAL bands.' },
            { q: 'What happens when an alert is critical?',    a: 'Account auto-suspended after 30 minutes if unacknowledged. Incident case opened automatically with full SHAP audit trail.' },
            { q: 'Is the product preview showing live data?',  a: "No. This page uses illustrative sample data. Select a user in the preview to explore a sample alert, or sign in to your organization's deployment for real telemetry." },
          ].map(({ q, a }) => (
            <details key={q}>
              <summary>{q}<X size={16} /></summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="lp-cta-section lp-reveal">
        <div className="lp-cta-glow" aria-hidden="true" />
        <div className="lp-cta-inner lp-container">
          <Eyebrow>Private by architecture</Eyebrow>
          <h2>Stop threats <span>before they become breaches.</span></h2>
          <div className="lp-cta-trust">
            <span><Check size={11} />Self-hosted</span>
            <span className="lp-cta-trust-divider" />
            <span><Check size={11} />No cloud dependency</span>
            <span className="lp-cta-trust-divider" />
            <span><Check size={11} />Docker Compose</span>
          </div>
        </div>
      </section>

      {/* ── Alert detail modal ── */}
      {alert && (
        <Modal title="User-day risk overview" onClose={() => setSelectedAlert(null)}>
          <div className="lp-alert-detail-heading">
            <div>
              <span className="lp-mono">{alert.id}</span>
              <p>{alert.department}</p>
            </div>
            <SeverityPill severity={alert.severity} />
          </div>
          <div className="lp-detail-score">
            <span>Daily risk score</span>
            <strong className="lp-mono">{alert.score}<small> / 1.00</small></strong>
          </div>
          <div className="lp-detail-field">
            <span>MITRE ATT&amp;CK technique</span>
            <strong>{alert.technique} {alert.technique !== '—' && '·'} {alert.name}</strong>
          </div>
          <div className="lp-detail-field">
            <span>Response</span>
            <p>{RISK_LEVELS.find(r => r.severity === alert.severity)?.text}</p>
          </div>
          {selectedAlert === 0 && (
            <div className="lp-detail-evidence">
              <h4>Leading risk signals</h4>
              {SHAP_FEATURES.slice(0, 3).map(f => (
                <div key={f.label}>
                  <span>{f.label}</span>
                  <span className="lp-mono">{f.value}</span>
                </div>
              ))}
            </div>
          )}
          <p className="lp-sample-notice">
            Illustrative sample data, not live telemetry. Sign in to your deployment to investigate real alerts.
          </p>
          <button className="lp-btn lp-btn-primary" style={{ width: '100%' }}
            onClick={() => { setSelectedAlert(null); openSignIn() }}>
            Open your platform <ArrowRight size={16} />
          </button>
        </Modal>
      )}

    </div>
  )
}
