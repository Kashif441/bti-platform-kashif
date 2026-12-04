import { useState, useRef } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  Shield, Eye, EyeOff, AlertCircle, ArrowLeft, Lock, Mail,
  Activity, Server, User, AlertTriangle,
} from 'lucide-react'
import api from '../api/client'
import { setAuth } from '../utils/auth'
import { getApiError } from '../utils/format'

// Quick-access demo buttons are a local development convenience. They are baked
// in at build time, so set VITE_SHOW_DEMO_LOGIN=false in the frontend build args
// for any shared/public deployment to keep the credentials out of the bundle.
const SHOW_DEMO_LOGIN = import.meta.env.VITE_SHOW_DEMO_LOGIN !== 'false'

const DEMO_USERS = SHOW_DEMO_LOGIN ? [
  { email: 'admin@bti.local',    password: 'Admin@1234',  role: 'Admin',    icon: Shield   },
  { email: 'ithead@bti.local',   password: 'Admin@1234',  role: 'IT Head',  icon: Server   },
  { email: 'analyst@bti.local',  password: 'Demo@1234',   role: 'Analyst',  icon: Activity },
  { email: 'employee@bti.local', password: 'Demo@1234',   role: 'Employee', icon: User     },
] : []

const CHART_BARS = [14, 22, 18, 30, 24, 40, 32, 48, 28, 44, 56, 46, 68, 52, 84]

const PREVIEW_ROWS = [
  { id: 'JTM0223', dept: 'Engineering', score: 0.91, color: '#dc2626', band: 'CRIT' },
  { id: 'RKB0871', dept: 'Finance',     score: 0.78, color: '#ea580c', band: 'HIGH' },
]

export default function Login() {
  const [form, setForm]             = useState({ username: '', password: '' })
  const [showPw, setShowPw]         = useState(false)
  const [loading, setLoading]       = useState(false)
  const [error, setError]           = useState('')
  const [forgotOpen, setForgotOpen] = useState(false)
  const [hovered, setHovered]       = useState(null)
  const [selectedRole, setSelectedRole] = useState('')
  const passwordRef = useRef(null)
  const navigate    = useNavigate()

  const handleSubmit = async e => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const params = new URLSearchParams()
      params.append('username', form.username)
      params.append('password', form.password)
      const { data } = await api.post('/auth/login', params)
      let fullName = ''
      try {
        const me = await api.get('/auth/me', { headers: { Authorization: `Bearer ${data.access_token}` } })
        fullName = me.data?.full_name || ''
      } catch { void 0 }
      setAuth(data.access_token, {
        email: form.username, role: data.role, user_id: data.user_id,
        full_name: fullName, totp_enabled: data.totp_enabled,
        security_questions_set: data.security_questions_set,
      })
      if (!data.security_questions_set) navigate('/setup-security-questions')
      else if (!data.totp_enabled)      navigate('/setup-totp')
      else navigate(data.role === 'employee' ? '/storage' : '/dashboard')
    } catch (err) {
      const detail = getApiError(err, '')
      if (detail.startsWith('SECURITY_CHALLENGE:')) {
        navigate(`/security-challenge?email=${encodeURIComponent(form.username)}`)
        return
      }
      setError(detail || 'Invalid credentials. Please try again.')
    } finally { setLoading(false) }
  }

  const selectDemo = async user => {
    setError('')
    setSelectedRole(user.role)
    setLoading(true)
    try {
      const params = new URLSearchParams()
      params.append('username', user.email)
      params.append('password', user.password)
      const { data } = await api.post('/auth/login', params)
      let fullName = ''
      try {
        const me = await api.get('/auth/me', { headers: { Authorization: `Bearer ${data.access_token}` } })
        fullName = me.data?.full_name || ''
      } catch { void 0 }
      setAuth(data.access_token, {
        email: user.email, role: data.role, user_id: data.user_id,
        full_name: fullName, totp_enabled: data.totp_enabled,
        security_questions_set: data.security_questions_set,
      })
      if (!data.security_questions_set) navigate('/setup-security-questions')
      else if (!data.totp_enabled)      navigate('/setup-totp')
      else navigate(data.role === 'employee' ? '/storage' : '/dashboard')
    } catch (err) {
      setError('Demo login failed. Please use the form above.')
    } finally { setLoading(false); setSelectedRole('') }
  }

  return (
    <>
      <style>{`
        @keyframes bti-spin { to { transform: rotate(360deg); } }
        body { margin: 0; }
        .bti-login { display: flex; height: 100dvh; overflow: hidden; font-family: 'Inter', system-ui, sans-serif; }

        /* Autofill */
        .bti-field:-webkit-autofill,
        .bti-field:-webkit-autofill:hover,
        .bti-field:-webkit-autofill:focus {
          -webkit-box-shadow: 0 0 0 1000px #fff inset !important;
          -webkit-text-fill-color: #0f172a !important;
          caret-color: #0f172a;
          transition: background-color 5000s ease-in-out 0s;
        }

        /* Left panel: show on 860px+ */
        .bti-left  { display: flex; }
        .bti-m-logo { display: none; }
        @media (max-width: 859px) {
          .bti-left  { display: none; }
          .bti-m-logo { display: flex; }
          .bti-back { margin-left: auto; }
        }
        @media (max-width: 859px) and (min-width: 600px) {
          .bti-left { display: flex !important; width: 300px !important; }
        }

        /* Tight viewports */
        @media (max-height: 680px) {
          .bti-form-wrap { padding: 16px !important; }
          .bti-heading-gap { margin-bottom: 14px !important; }
          .bti-field-gap { gap: 10px !important; }
          .bti-demo-gap { margin-top: 14px !important; }
        }
      `}</style>

      <div className="bti-login">

        {/* ════════════════════════════════════
            LEFT - Product Identity Panel
        ════════════════════════════════════ */}
        <aside className="bti-left" style={{
          width: 460, flexShrink: 0, flexDirection: 'column',
          background: '#080e1c',
          color: '#fff', height: '100%',
          position: 'relative', overflow: 'hidden',
          padding: '28px 32px',
        }}>

          {/* Dot grid texture */}
          <div style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.028) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }} />
          {/* Cyan glow - anchored bottom-left */}
          <div style={{
            position: 'absolute', bottom: -100, left: -80, width: 400, height: 400,
            background: 'radial-gradient(circle, rgba(14,165,233,0.09) 0%, transparent 65%)',
            pointerEvents: 'none',
          }} />

          {/* Subtle top scan line */}
          <div style={{
            position: 'absolute', top: 0, left: 0, right: 0, height: 1,
            background: 'linear-gradient(90deg, transparent, rgba(14,165,233,0.4), transparent)',
            pointerEvents: 'none',
          }} />

          <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>

            {/* ── Brand ── */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
              <div style={{
                width: 34, height: 34, borderRadius: 8, flexShrink: 0,
                border: '1px solid rgba(14,165,233,0.35)',
                background: 'rgba(14,165,233,0.1)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Shield size={16} style={{ color: '#38bdf8' }} />
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', letterSpacing: '-0.01em' }}>BTI Platform</div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', marginTop: 1 }}>Behavioral Threat Intelligence</div>
              </div>
            </div>

            {/* ── Signal accent ── */}
            <div style={{ display: 'flex', gap: 3, marginBottom: 10 }}>
              {[1, 0.6, 0.3].map((o, i) => (
                <div key={i} style={{ width: 20, height: 2, background: '#38bdf8', opacity: o, borderRadius: 1 }} />
              ))}
            </div>

            {/* ── Category label ── */}
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.09em', textTransform: 'uppercase', color: '#38bdf8', marginBottom: 10 }}>
              Insider Threat Detection
            </div>

            {/* ── Main headline ── */}
            <h1 style={{
              fontFamily: "'Sora', system-ui, sans-serif",
              fontSize: 24, fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.03em',
              margin: '0 0 10px', color: '#fff',
            }}>
              Catch threats{' '}
              <span style={{ color: '#38bdf8' }}>before they become incidents.</span>
            </h1>

            {/* ── Description ── */}
            <p style={{ fontSize: 12, lineHeight: 1.6, color: 'rgba(255,255,255,0.45)', margin: '0 0 16px' }}>
              Three ML models, one fused behavioral signal. SOC-grade case management, self-hosted.
            </p>

            {/* Spacer - pushes stats+preview to vertical center */}
            <div style={{ flex: 1 }} />

            {/* ── Stats strip ── */}
            <div style={{
              display: 'flex', alignItems: 'stretch', gap: 0,
              border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, overflow: 'hidden',
            }}>
              {[
                { value: '3',    label: 'ML Models' },
                { value: '40+',  label: 'MITRE TTPs' },
                { value: '0.80', label: 'XGB AUROC' },
              ].map((s, i) => (
                <div key={s.label} style={{
                  flex: 1, padding: '10px 14px', textAlign: 'center',
                  borderLeft: i > 0 ? '1px solid rgba(255,255,255,0.08)' : undefined,
                  background: 'rgba(255,255,255,0.03)',
                }}>
                  <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 18, fontWeight: 800, color: '#fff', lineHeight: 1 }}>{s.value}</div>
                  <div style={{ fontSize: 9, fontWeight: 600, color: 'rgba(255,255,255,0.3)', marginTop: 5, textTransform: 'uppercase', letterSpacing: '.06em' }}>{s.label}</div>
                </div>
              ))}
            </div>

            {/* ── Threat preview ── */}
            <div style={{ marginTop: 16 }}>
              <div style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.09)',
                borderRadius: 8, overflow: 'hidden',
              }}>
                {/* Window chrome */}
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '7px 11px',
                  background: 'rgba(0,0,0,0.2)',
                  borderBottom: '1px solid rgba(255,255,255,0.06)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ display: 'flex', gap: 3 }}>
                      {['#ef4444','#f59e0b','#22c55e'].map(c => (
                        <span key={c} style={{ width: 5, height: 5, borderRadius: '50%', background: c, opacity: 0.7 }} />
                      ))}
                    </span>
                    <Activity size={9} style={{ color: '#38bdf8' }} />
                    <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>Threat overview</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 16 }}>
                    {CHART_BARS.map((h, i) => (
                      <div key={i} style={{
                        width: 2, height: `${h}%`, borderRadius: 1,
                        background: i >= 12 ? '#38bdf8' : 'rgba(255,255,255,0.15)',
                      }} />
                    ))}
                  </div>
                </div>

                {/* Score rows */}
                {PREVIEW_ROWS.map((row, i) => (
                  <div key={row.id} style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '6px 11px',
                    borderTop: i > 0 ? '1px solid rgba(255,255,255,0.05)' : undefined,
                  }}>
                    <div style={{ width: 3, height: 20, borderRadius: 2, background: row.color, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, fontWeight: 700, color: '#fff' }}>{row.id}</div>
                      <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.3)', marginTop: 1 }}>{row.dept}</div>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ height: 2, borderRadius: 1, background: 'rgba(255,255,255,0.1)' }}>
                        <div style={{ height: '100%', width: `${row.score * 100}%`, background: row.color, borderRadius: 1 }} />
                      </div>
                    </div>
                    <span style={{
                      fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 3,
                      color: row.color, background: `${row.color}22`, letterSpacing: '.04em',
                    }}>{row.band}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Spacer - balances bottom */}
            <div style={{ flex: 1 }} />

          </div>
        </aside>

        {/* ════════════════════════════════════
            RIGHT - Authentication
        ════════════════════════════════════ */}
        <div style={{
          flex: 1, display: 'flex', flexDirection: 'column',
          background: '#fff', minWidth: 0, height: '100%', overflow: 'hidden',
        }}>

          {/* Top bar */}
          <header style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            height: 48, padding: '0 32px', flexShrink: 0,
            borderBottom: '1px solid #f1f5f9',
          }}>
            {/* Mobile brand (hidden on desktop) */}
            <div className="bti-m-logo" style={{ alignItems: 'center', gap: 7 }}>
              <div style={{ width: 26, height: 26, borderRadius: 6, background: '#080e1c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Shield size={13} style={{ color: '#38bdf8' }} />
              </div>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>BTI Platform</span>
            </div>

            <Link to="/" className="bti-back" style={{
              display: 'flex', alignItems: 'center', gap: 5,
              fontSize: 12, fontWeight: 500, color: '#64748b', textDecoration: 'none',
            }}
              onMouseEnter={e => e.currentTarget.style.color = '#0f172a'}
              onMouseLeave={e => e.currentTarget.style.color = '#64748b'}
            >
              <ArrowLeft size={13} /> Back to Home
            </Link>

          </header>

          {/* Auth form - vertically centered */}
          <main className="bti-form-wrap" style={{
            flex: 1, minHeight: 0, overflowY: 'auto',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            padding: '24px 32px 0',
          }}>
            <div style={{ width: '100%', maxWidth: 360 }}>

              {/* ── Heading ── */}
              <div className="bti-heading-gap" style={{ marginBottom: 22 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <div style={{
                    width: 34, height: 34, borderRadius: 8, flexShrink: 0,
                    background: '#080e1c',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Shield size={16} style={{ color: '#38bdf8' }} />
                  </div>
                  <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', letterSpacing: '.04em' }}>
                    Secure authentication
                  </div>
                </div>
                <h2 style={{
                  fontFamily: "'Sora', system-ui, sans-serif",
                  fontSize: 24, fontWeight: 800, letterSpacing: '-0.025em',
                  color: '#080e1c', margin: '0 0 6px',
                }}>
                  Welcome back
                </h2>
                {/* Cyan accent mark */}
                <div style={{ display: 'flex', gap: 2 }}>
                  <div style={{ width: 24, height: 2, background: '#0ea5e9', borderRadius: 1 }} />
                  <div style={{ width: 6,  height: 2, background: '#0ea5e9', borderRadius: 1, opacity: 0.4 }} />
                </div>
              </div>

              {/* Error */}
              {error && (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '8px 12px', borderRadius: 7, marginBottom: 14,
                  background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', fontSize: 12,
                }}>
                  <AlertCircle size={13} style={{ flexShrink: 0 }} />
                  {error}
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmit}>
                <div className="bti-field-gap" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

                  {/* Email */}
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#334155', marginBottom: 5 }}>
                      Email address
                    </label>
                    <div style={{ position: 'relative' }}>
                      <Mail size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', pointerEvents: 'none' }} />
                      <input
                        type="email" placeholder="analyst@bti.local"
                        autoComplete="username" autoCapitalize="none" spellCheck={false} required
                        value={form.username}
                        onChange={e => { setForm(f => ({ ...f, username: e.target.value })); setSelectedRole(''); setError('') }}
                        className="bti-field"
                        style={{
                          width: '100%', boxSizing: 'border-box',
                          paddingLeft: 32, paddingRight: 12, paddingTop: 9, paddingBottom: 9,
                          border: '1px solid #e2e8f0', borderRadius: 7,
                          fontSize: 13, color: '#0f172a', background: '#fff',
                          outline: 'none', transition: 'border-color .15s, box-shadow .15s',
                        }}
                        onFocus={e => { e.target.style.borderColor = '#0ea5e9'; e.target.style.boxShadow = '0 0 0 3px rgba(14,165,233,0.12)' }}
                        onBlur={e =>  { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none' }}
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                      <label style={{ fontSize: 11, fontWeight: 600, color: '#334155' }}>Password</label>
                      <button type="button" onClick={() => setForgotOpen(v => !v)}
                        style={{ fontSize: 11, fontWeight: 500, color: '#0ea5e9', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                        Forgot password?
                      </button>
                    </div>
                    <div style={{ position: 'relative' }}>
                      <Lock size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', pointerEvents: 'none' }} />
                      <input
                        ref={passwordRef}
                        type={showPw ? 'text' : 'password'} placeholder="••••••••"
                        autoComplete="current-password" required
                        value={form.password}
                        onChange={e => { setForm(f => ({ ...f, password: e.target.value })); setSelectedRole(''); setError('') }}
                        className="bti-field"
                        style={{
                          width: '100%', boxSizing: 'border-box',
                          paddingLeft: 32, paddingRight: 36, paddingTop: 9, paddingBottom: 9,
                          border: '1px solid #e2e8f0', borderRadius: 7,
                          fontSize: 13, color: '#0f172a', background: '#fff',
                          outline: 'none', transition: 'border-color .15s, box-shadow .15s',
                        }}
                        onFocus={e => { e.target.style.borderColor = '#0ea5e9'; e.target.style.boxShadow = '0 0 0 3px rgba(14,165,233,0.12)' }}
                        onBlur={e =>  { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none' }}
                      />
                      <button type="button" onClick={() => setShowPw(v => !v)}
                        aria-label={showPw ? 'Hide password' : 'Show password'}
                        style={{ position: 'absolute', right: 9, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', alignItems: 'center', padding: 2 }}>
                        {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    {forgotOpen && (
                      <div style={{
                        marginTop: 7, display: 'flex', alignItems: 'flex-start', gap: 7,
                        padding: '7px 10px', borderRadius: 7,
                        background: '#f0f9ff', border: '1px solid #bae6fd', color: '#0369a1',
                        fontSize: 11, lineHeight: 1.5,
                      }}>
                        <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
                        Contact your administrator to reset your password.
                      </div>
                    )}
                  </div>

                </div>

                {/* Sign In button - CYAN */}
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    width: '100%', marginTop: 16,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                    padding: '10px 16px', borderRadius: 7, border: 'none',
                    cursor: loading ? 'not-allowed' : 'pointer',
                    background: loading ? '#94a3b8' : '#0284c7',
                    color: '#fff', fontSize: 13, fontWeight: 600,
                    letterSpacing: '.01em',
                    boxShadow: loading ? 'none' : '0 2px 12px rgba(2,132,199,0.3)',
                    transition: 'background .15s, box-shadow .15s',
                  }}
                  onMouseEnter={e => { if (!loading) { e.currentTarget.style.background = '#0369a1'; e.currentTarget.style.boxShadow = '0 4px 16px rgba(2,132,199,0.4)' } }}
                  onMouseLeave={e => { if (!loading) { e.currentTarget.style.background = '#0284c7'; e.currentTarget.style.boxShadow = '0 2px 12px rgba(2,132,199,0.3)' } }}
                >
                  {loading ? (
                    <>
                      <span style={{
                        width: 13, height: 13, border: '2px solid rgba(255,255,255,0.3)',
                        borderTopColor: '#fff', borderRadius: '50%',
                        animation: 'bti-spin 0.7s linear infinite', flexShrink: 0,
                      }} />
                      Authenticating…
                    </>
                  ) : 'Sign In'}
                </button>
              </form>

              {/* ── Demo access (local builds only; see SHOW_DEMO_LOGIN) ── */}
              {SHOW_DEMO_LOGIN && (
              <div className="bti-demo-gap" style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <div style={{ flex: 1, height: '1px', background: '#f1f5f9' }} />
                  <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 500, letterSpacing: '.02em' }}>Quick access</span>
                  <div style={{ flex: 1, height: '1px', background: '#f1f5f9' }} />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  {DEMO_USERS.map(u => {
                    const Icon = u.icon
                    const active = selectedRole === u.role
                    return (
                      <button
                        key={u.role}
                        type="button"
                        disabled={loading}
                        onClick={() => selectDemo(u)}
                        onMouseEnter={e => { if (!active) e.currentTarget.style.borderColor = '#0ea5e9' }}
                        onMouseLeave={e => { if (!active) e.currentTarget.style.borderColor = '#e2e8f0' }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 7,
                          padding: '7px 10px', borderRadius: 7, border: `1px solid ${active ? '#0ea5e9' : '#e2e8f0'}`,
                          background: active ? '#f0f9ff' : '#fafafa',
                          cursor: loading ? 'not-allowed' : 'pointer',
                          transition: 'border-color .15s, background .15s',
                          textAlign: 'left',
                        }}
                      >
                        <Icon size={12} style={{ color: active ? '#0ea5e9' : '#94a3b8', flexShrink: 0 }} />
                        <span style={{ fontSize: 11, fontWeight: 600, color: active ? '#0369a1' : '#475569' }}>{u.role}</span>
                      </button>
                    )
                  })}
                </div>

              </div>
              )}

            </div>
          </main>

        </div>

      </div>
    </>
  )
}
