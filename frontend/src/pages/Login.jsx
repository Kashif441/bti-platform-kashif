import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Shield, Eye, EyeOff, AlertCircle,
  Activity, Target, Zap, Brain, ChevronRight,
} from 'lucide-react'
import api from '../api/client'
import { setAuth } from '../utils/auth'
import { getApiError } from '../utils/format'

const DEMO_USERS = [
  ['admin@bti.local',    'Admin',    '#0f172a'],
  ['ithead@bti.local',   'IT Head',  '#334155'],
  ['manager@bti.local',  'Manager',  '#0891b2'],
  ['analyst@bti.local',  'Analyst',  '#16a34a'],
  ['employee@bti.local', 'Employee', '#f59e0b'],
]

/*
  Bubble colors are taken directly from the dashboard's own palette:
  cyan #0891b2, high-orange #ea580c, low-green #16a34a, navy #0f172a
*/
const BUBBLES = [
  { icon: Activity, label: 'ML Models',  value: '3',    color: '#0891b2', size: 78, style: { top: '14%', left: '7%'  } },
  { icon: Target,   label: 'MITRE TTPs', value: '40+',  color: '#ea580c', size: 74, style: { top: '12%', right: '7%' } },
  { icon: Zap,      label: 'Real-time',  value: 'Live', color: '#16a34a', size: 72, style: { top: '60%', left: '6%'  } },
  { icon: Brain,    label: 'SOC-Grade',  value: 'CERT', color: '#0f172a', size: 76, style: { top: '58%', right: '6%' } },
]

/* Same radii as the dashboard orbital */
const RING_RADII = [78, 128, 178, 230]

function CapabilityBubble({ icon: Icon, label, value, color, size, style }) {
  return (
    <div
      className="absolute flex flex-col items-center justify-center rounded-full text-center select-none animate-float"
      style={{
        width: size, height: size,
        /* Mirrors dashboard MetricBubble: white glass on light bg */
        background: 'rgba(255,255,255,0.88)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        boxShadow: '0 8px 32px rgba(15,23,42,0.12), 0 2px 8px rgba(15,23,42,0.08), inset 0 1px 0 rgba(255,255,255,1)',
        border: '1.5px solid rgba(255,255,255,0.96)',
        ...style,
      }}
    >
      <div
        className="w-5 h-5 rounded-md flex items-center justify-center mb-0.5"
        style={{ background: `${color}18`, border: `1px solid ${color}30` }}
      >
        <Icon size={10} style={{ color }} />
      </div>
      <p className="font-black leading-none font-mono" style={{ color, fontSize: size >= 76 ? 16 : 14 }}>
        {value}
      </p>
      <p className="text-[8px] font-semibold uppercase tracking-wide mt-0.5 leading-tight px-1 text-center text-slate-400">
        {label}
      </p>
    </div>
  )
}

export default function Login() {
  const [form, setForm]       = useState({ username: '', password: '' })
  const [showPw, setShowPw]   = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')
  const navigate = useNavigate()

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
      } catch (e) { void e }
      setAuth(data.access_token, {
        email:                  form.username,
        role:                   data.role,
        user_id:                data.user_id,
        full_name:              fullName,
        totp_enabled:           data.totp_enabled,
        security_questions_set: data.security_questions_set,
      })
      if (!data.security_questions_set) {
        navigate('/setup-security-questions')
      } else if (data.role === 'employee' && !data.totp_enabled) {
        navigate('/setup-totp')
      } else {
        navigate(data.role === 'employee' ? '/storage' : '/dashboard')
      }
    } catch (err) {
      const detail = getApiError(err, '')
      if (detail.startsWith('SECURITY_CHALLENGE:')) {
        navigate(`/security-challenge?email=${encodeURIComponent(form.username)}`)
        return
      }
      setError(detail || 'Invalid credentials. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex">

      {/* ════════════════════════════════════
          LEFT PANEL
          Dark navy — mirrors the dashboard's
          card/sidebar/btn-primary dark tones.
          The orbital visual is the inverted
          counterpart of the dashboard hero.
      ════════════════════════════════════ */}
      <div
        className="hidden lg:flex flex-col w-[46%] xl:w-[44%] relative overflow-hidden"
        style={{ background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #0f172a 100%)' }}
      >
        {/* Dot texture — same grid as dashboard, inverted colour */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.055) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />

        {/* Soft radial glow — inverted of dashboard's rgba(15,23,42,0.05) */}
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
          <div style={{
            width: 400, height: 400,
            background: 'radial-gradient(circle, rgba(255,255,255,0.04) 0%, transparent 70%)',
            borderRadius: '50%',
          }} />
        </div>

        {/* Brand bar */}
        <div className="relative z-20 flex items-center gap-3 px-8 py-5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              /* Matches dashboard shield inner: #1e293b → #0f172a */
              background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
              boxShadow: '0 4px 16px rgba(15,23,42,0.5)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <Shield size={17} className="text-white" />
          </div>
          <div>
            <p className="text-white font-bold text-[14px] leading-none tracking-tight">BTI Platform</p>
            <p className="text-[10px] mt-0.5 leading-none text-slate-400">
              Behavioral Threat Intelligence
            </p>
          </div>
          {/* Live pill — matches dashboard status label style (slate pulse dot) */}
          <div className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full"
            style={{ background: 'rgba(22,163,74,0.15)', border: '1px solid rgba(22,163,74,0.3)' }}>
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse shrink-0" />
            <span className="text-[10px] font-semibold text-green-400">LIVE</span>
          </div>
        </div>

        {/* ── Orbital hero ──
            Ring colours are white/light because the background is dark navy —
            exact inverse of the dashboard (dark rings on light bg).
            All ring/pulse/spin elements: top 50% left 50%.
            Static rings also get transform:translate(-50%,-50%).
            Spin/pulse rings: keyframe already owns the translate.
        ── */}
        <div className="absolute inset-0 pointer-events-none">

          {/* Static concentric rings — same radii as dashboard [78,128,178,230] */}
          {RING_RADII.map((r, i) => (
            <div
              key={r}
              className="absolute rounded-full"
              style={{
                width: r * 2,
                height: r * 2,
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                border: `${i === 0 ? 2 : 1.5}px solid rgba(255,255,255,${(0.16 - i * 0.03).toFixed(3)})`,
              }}
            />
          ))}

          {/* Slow-spin dashed outer ring — keyframe owns translate */}
          <div
            className="animate-spin-slow absolute rounded-full"
            style={{
              width: 270 * 2,
              height: 270 * 2,
              top: '50%',
              left: '50%',
              border: '1.5px dashed rgba(255,255,255,0.08)',
            }}
          />

          {/* Expanding pulse rings — keyframe owns translate + scale */}
          <div className="animate-pulse-ring absolute rounded-full" style={{
            width: 140 * 2, height: 140 * 2,
            top: '50%', left: '50%',
            border: '2.5px solid rgba(255,255,255,0.12)',
          }} />
          <div className="animate-pulse-ring-2 absolute rounded-full" style={{
            width: 140 * 2, height: 140 * 2,
            top: '50%', left: '50%',
            border: '2.5px solid rgba(255,255,255,0.07)',
          }} />

          {/* Center BTI shield — mirrors dashboard exactly but inverted:
              dashboard = white outer circle + dark inner
              here      = dark/glass outer circle + dark inner (same inner) */}
          <div
            className="absolute"
            style={{ top: '50%', left: '50%', transform: 'translate(-50%, -50%)', zIndex: 10 }}
          >
            <div className="flex flex-col items-center">
              <div
                className="w-[80px] h-[80px] rounded-full flex items-center justify-center"
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  boxShadow: '0 0 0 10px rgba(255,255,255,0.05), 0 0 0 22px rgba(255,255,255,0.02), 0 16px 48px rgba(0,0,0,0.35)',
                  border: '1.5px solid rgba(255,255,255,0.14)',
                }}
              >
                {/* Exact same gradient as dashboard shield */}
                <div
                  className="w-[50px] h-[50px] rounded-2xl flex flex-col items-center justify-center"
                  style={{
                    background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                    boxShadow: '0 4px 16px rgba(15,23,42,0.5)',
                  }}
                >
                  <Shield size={22} className="text-white mb-0.5" />
                  <span className="text-[6px] font-black text-slate-300 tracking-[0.18em]">BTI</span>
                </div>
              </div>
              <p className="text-[9px] mt-2.5 font-medium text-slate-500">
                Continuous Monitoring
              </p>
            </div>
          </div>

          {/* Capability bubbles */}
          {BUBBLES.map(b => <CapabilityBubble key={b.label} {...b} />)}
        </div>

        {/* Bottom copy */}
        <div className="relative z-20 mt-auto px-8 py-6">
          <div
            className="rounded-xl p-4"
            style={{
              background: 'rgba(15,23,42,0.6)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid rgba(255,255,255,0.07)',
            }}
          >
            <h2 className="text-xl font-bold text-white leading-snug mb-1">
              Detect insider threats&nbsp;
              <span className="text-slate-400">before they escalate.</span>
            </h2>
            <p className="text-[12px] leading-relaxed text-slate-500">
              ML-powered behavioral analysis · MITRE ATT&amp;CK · SOC-grade alerting
            </p>
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════
          RIGHT PANEL
          Background = exact dashboard hero gradient.
          Dot texture = exact dashboard dot texture.
          Button = exact btn-primary from index.css.
      ════════════════════════════════════ */}
      <div
        className="flex-1 flex items-center justify-center relative overflow-y-auto py-8 px-6 sm:px-10"
        style={{ background: 'linear-gradient(145deg, #f1f5f9 0%, #e8edf5 45%, #e2e8f0 100%)' }}
      >
        {/* Exact dashboard dot texture */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(15,23,42,0.08) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />

        <div className="w-full max-w-[340px] animate-slide-in relative z-10">

          {/* Mobile brand */}
          <div className="lg:hidden text-center mb-8">
            <div
              className="inline-flex items-center justify-center w-14 h-14 rounded-2xl mb-4"
              style={{
                background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                boxShadow: '0 4px 20px rgba(15,23,42,0.35)',
              }}
            >
              <Shield size={26} className="text-white" />
            </div>
            <h1 className="text-2xl font-bold text-text-primary">BTI Platform</h1>
            <p className="text-text-secondary text-sm mt-1">Behavioral Threat Intelligence</p>
          </div>

          {/* Form card — matches .card from index.css */}
          <div
            className="rounded-2xl overflow-hidden bg-white"
            style={{
              boxShadow: '0 4px 24px rgba(15,23,42,0.10), 0 1px 4px rgba(15,23,42,0.06)',
              border: '1px solid #e2e8f0',
            }}
          >
            {/* Dark header — exact btn-primary gradient */}
            <div
              className="px-5 py-3.5 flex items-center gap-3"
              style={{
                background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
              }}
            >
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                style={{
                  background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                <Shield size={13} className="text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white text-[12px] font-bold leading-none">Secure Authentication</p>
                <p className="text-[10px] mt-0.5 text-slate-400">BTI Platform · Internal Access</p>
              </div>
              <div
                className="flex items-center gap-1.5 px-2 py-0.5 rounded-full shrink-0"
                style={{ background: 'rgba(22,163,74,0.2)', border: '1px solid rgba(22,163,74,0.35)' }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="text-[9px] font-bold text-green-400 tracking-wide">SECURE</span>
              </div>
            </div>

            <div className="p-5">
              <div className="mb-4">
                <h2 className="text-[16px] font-bold text-text-primary">Welcome back</h2>
                <p className="text-[11px] text-text-muted mt-0.5">Sign in to your account to continue</p>
              </div>

              {error && (
                <div
                  className="flex items-center gap-2 p-3 rounded-lg text-[12px] mb-3"
                  style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}
                >
                  <AlertCircle size={13} className="shrink-0" />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                <div>
                  <label className="label">Email Address</label>
                  <input
                    className="input"
                    type="email"
                    placeholder="analyst@bti.local"
                    value={form.username}
                    onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                    required
                  />
                </div>

                <div>
                  <div className="flex items-baseline justify-between mb-1.5">
                    <span className="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                      Password
                    </span>
                    <button
                      type="button"
                      className="text-[11px] font-medium text-text-secondary hover:text-text-primary hover:underline transition-colors"
                      onClick={() => alert('Contact your administrator to reset your password.')}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      className="input pr-10"
                      type={showPw ? 'text' : 'password'}
                      placeholder="••••••••"
                      value={form.password}
                      onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-secondary transition-colors"
                    >
                      {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>

                {/* btn-primary equivalent — exact gradient + shadow from index.css */}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-[13px] font-semibold text-white transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                    boxShadow: '0 1px 3px rgba(15,23,42,0.3), inset 0 1px 0 rgba(255,255,255,0.1)',
                  }}
                  onMouseEnter={e => {
                    if (!loading) {
                      e.currentTarget.style.background = 'linear-gradient(135deg, #1e293b 0%, #1e293b 100%)'
                      e.currentTarget.style.boxShadow  = '0 4px 12px rgba(15,23,42,0.4), inset 0 1px 0 rgba(255,255,255,0.1)'
                    }
                  }}
                  onMouseLeave={e => {
                    if (!loading) {
                      e.currentTarget.style.background = 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)'
                      e.currentTarget.style.boxShadow  = '0 1px 3px rgba(15,23,42,0.3), inset 0 1px 0 rgba(255,255,255,0.1)'
                    }
                  }}
                >
                  {loading ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Authenticating...
                    </>
                  ) : (
                    <>
                      Sign In
                      <ChevronRight size={14} className="opacity-70" />
                    </>
                  )}
                </button>
              </form>

              {/* Demo access */}
              <div className="mt-4 pt-3 border-t border-border">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-text-muted mb-2">
                  Quick Demo Access
                </p>
                <div className="grid grid-cols-2 gap-1">
                  {DEMO_USERS.map(([email, role, color]) => (
                    <button
                      key={email}
                      onClick={() => setForm({ username: email, password: 'password' })}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg transition-all text-left group border border-border hover:border-border-strong hover:bg-bg-800"
                    >
                      <div
                        className="w-5 h-5 rounded-md flex items-center justify-center text-[9px] font-bold text-white shrink-0"
                        style={{ background: color }}
                      >
                        {role[0]}
                      </div>
                      <span className="text-[11px] font-semibold text-text-primary truncate">{role}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
