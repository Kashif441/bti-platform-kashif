import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  Shield, Eye, EyeOff, AlertCircle,
  Activity, Target, Zap, Brain, ChevronRight, ArrowLeft,
} from 'lucide-react'
import api from '../api/client'
import { setAuth } from '../utils/auth'
import { getApiError } from '../utils/format'

const DEMO_USERS = [
  ['admin@bti.local',    'Admin',    '#0f172a'],
  ['ithead@bti.local',   'IT Head',  '#334155'],
  ['analyst@bti.local',  'Analyst',  '#16a34a'],
  ['employee@bti.local', 'Employee', '#f59e0b'],
]

/* Positions mirror Landing page orbital bubble pattern, scaled to full viewport */
const BUBBLES = [
  { icon: Activity, label: 'ML Models',  value: '3',    color: '#0891b2', iconBg: 'rgba(8,145,178,.12)',  iconBorder: 'rgba(8,145,178,.25)',  size: 78, style: { top: '32%', left: '7%'  } },
  { icon: Target,   label: 'MITRE TTPs', value: '40+',  color: '#ea580c', iconBg: 'rgba(234,88,12,.1)',   iconBorder: 'rgba(234,88,12,.2)',   size: 74, style: { top: '28%', right: '7%' } },
  { icon: Zap,      label: 'Real-time',  value: 'Live', color: '#16a34a', iconBg: 'rgba(22,163,74,.1)',   iconBorder: 'rgba(22,163,74,.2)',   size: 72, style: { top: '62%', left: '6%'  } },
  { icon: Brain,    label: 'SOC-Grade',  value: 'CERT', color: '#0f172a', iconBg: 'rgba(15,23,42,.08)',   iconBorder: 'rgba(15,23,42,.15)',   size: 76, style: { top: '59%', right: '6%' } },
]

const RING_RADII = [78, 128, 178, 230]

/* Styled to exactly match Landing page floating bubbles */
function CapabilityBubble({ icon: Icon, label, value, color, iconBg, iconBorder, size, style }) {
  return (
    <div
      className="absolute flex flex-col items-center justify-center rounded-full text-center select-none animate-float"
      style={{
        width: size, height: size,
        background: 'rgba(255,255,255,0.88)',
        border: '1.5px solid rgba(255,255,255,0.96)',
        boxShadow: '0 8px 32px rgba(15,23,42,0.18), 0 2px 8px rgba(15,23,42,0.10), inset 0 1px 0 #fff',
        ...style,
      }}
    >
      <div
        style={{
          width: 22, height: 22, borderRadius: 7,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: iconBg, border: `1px solid ${iconBorder}`,
          marginBottom: 3,
        }}
      >
        <Icon size={11} style={{ color }} />
      </div>
      <p
        style={{
          fontFamily: "'JetBrains Mono',monospace",
          fontWeight: 900,
          fontSize: size > 76 ? 16 : size > 72 ? 15 : 14,
          color,
          lineHeight: 1,
        }}
      >
        {value}
      </p>
      <p
        style={{
          fontSize: 8, fontWeight: 600, letterSpacing: '.06em',
          textTransform: 'uppercase', color: '#94a3b8',
          marginTop: 2, lineHeight: 1.2, paddingInline: 4, textAlign: 'center',
        }}
      >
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
    <div
      className="relative h-screen flex flex-col overflow-hidden"
      style={{ height: '100dvh', background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #0f172a 100%)' }}
    >

      {/* ── Dot texture — matches Landing hero ── */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.055) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />

      {/* ── Soft centred radial glow ── */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
        <div style={{
          width: 700, height: 700,
          background: 'radial-gradient(circle, rgba(255,255,255,0.025) 0%, transparent 60%)',
          borderRadius: '50%',
        }} />
      </div>

      {/* ── Orbital rings + center shield — desktop only, behind everything ── */}
      <div className="absolute inset-0 pointer-events-none hidden lg:block">
        {RING_RADII.map((r, i) => (
          <div
            key={r}
            className="absolute rounded-full"
            style={{
              width: r * 2, height: r * 2,
              top: '50%', left: '50%',
              transform: 'translate(-50%, -50%)',
              border: `${i === 0 ? 2 : 1.5}px solid rgba(255,255,255,${(0.09 - i * 0.015).toFixed(3)})`,
            }}
          />
        ))}
        <div
          className="animate-spin-slow absolute rounded-full"
          style={{ width: 540, height: 540, top: '50%', left: '50%', border: '1.5px dashed rgba(255,255,255,0.05)' }}
        />
        <div className="animate-pulse-ring absolute rounded-full" style={{
          width: 280, height: 280, top: '50%', left: '50%', border: '2px solid rgba(255,255,255,0.07)',
        }} />
        <div className="animate-pulse-ring-2 absolute rounded-full" style={{
          width: 280, height: 280, top: '50%', left: '50%', border: '2px solid rgba(255,255,255,0.04)',
        }} />
        {/* Center BTI shield — exact copy of Landing orbital center */}
        <div className="absolute" style={{ top: '50%', left: '50%', transform: 'translate(-50%,-50%)' }}>
          <div className="flex flex-col items-center">
            <div style={{
              width: 80, height: 80, borderRadius: '50%',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(255,255,255,0.08)',
              border: '1.5px solid rgba(255,255,255,0.14)',
              boxShadow: '0 0 0 10px rgba(255,255,255,0.04), 0 0 0 22px rgba(255,255,255,0.02), 0 16px 48px rgba(0,0,0,0.4)',
            }}>
              <div style={{
                width: 50, height: 50, borderRadius: 14,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                background: 'linear-gradient(135deg,#1e293b,#0f172a)',
                boxShadow: '0 4px 16px rgba(15,23,42,0.5)',
              }}>
                <Shield size={22} className="text-white" />
                <span style={{ fontSize: 6, fontWeight: 900, letterSpacing: '.18em', color: 'rgba(203,213,225,.8)' }}>BTI</span>
              </div>
            </div>
            <span style={{ fontSize: 9, fontWeight: 500, color: 'rgba(255,255,255,0.3)', marginTop: 10 }}>Continuous Monitoring</span>
          </div>
        </div>
      </div>

      {/* ── Four floating bubbles — desktop only, absolute relative to root ── */}
      <div className="hidden lg:block">
        {BUBBLES.map(b => <CapabilityBubble key={b.label} {...b} />)}
      </div>

      {/* ══════════════════════════════════════
          BRAND BAR — in flex flow, not absolute.
          Eliminates nested overflow-y-auto layout
          shift that caused the vertical movement.
      ══════════════════════════════════════ */}
      <div className="relative z-10 shrink-0 flex items-center gap-4 px-6 py-3">
        <Link
          to="/"
          aria-label="BTI Platform — back to home"
          className="flex items-center gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
        >
          <div
            className="shrink-0 transition-opacity group-hover:opacity-80"
            style={{
              width: 36, height: 36, borderRadius: 10,
              background: 'linear-gradient(135deg,#1e293b,#0f172a)',
              border: '1px solid rgba(255,255,255,0.12)',
              boxShadow: '0 4px 16px rgba(15,23,42,0.5)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Shield size={16} className="text-white" />
          </div>
          <div>
            <p style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 14, fontWeight: 700, color: '#fff', lineHeight: 1 }}>
              BTI Platform
            </p>
            <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>
              Behavioral Threat Intelligence
            </p>
          </div>
        </Link>

        <Link
          to="/"
          className="hidden sm:inline-flex items-center gap-1.5 text-[13px] font-medium text-white/65 hover:text-white transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 rounded px-1 py-0.5"
        >
          <ArrowLeft size={12} className="transition-transform group-hover:-translate-x-0.5" />
          Back to Home
        </Link>

        {/* LIVE pill — moved into brand bar to eliminate the separate absolute element */}
        <div
          className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full shrink-0"
          style={{ background: 'rgba(22,163,74,0.15)', border: '1px solid rgba(22,163,74,0.3)' }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse shrink-0" />
          <span className="text-[10px] font-semibold text-green-400">LIVE</span>
        </div>
      </div>

      {/* ══════════════════════════════════════
          AUTH CARD AREA — flex-1 min-h-0 keeps
          this div bounded to the remaining
          viewport height. overflow-y-auto lets
          it scroll internally on short viewports
          without ever creating a document-level
          scrollbar (which would cause layout shift).
      ══════════════════════════════════════ */}
      {/*
        Content area: flex-col + items-center so the card wrapper is the only flex child.
        my-auto on the card wrapper centers it when space allows, anchors to top when overflowing.
        This prevents the CSS align-items:center split-overflow bug where the top of the card
        slides above the scroll origin and becomes unreachable.
      */}
      <div className="flex-1 min-h-0 overflow-y-auto relative z-10 flex flex-col items-center px-4 py-3">
        <div className="w-full max-w-[420px] my-auto">

          {/* Mobile back to home */}
          <Link
            to="/"
            className="sm:hidden inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors mb-4 group"
          >
            <ArrowLeft size={12} className="transition-transform group-hover:-translate-x-0.5" />
            Back to Home
          </Link>

          {/* Mobile brand — matches Landing nav branding */}
          <div className="sm:hidden text-center mb-6">
            <Link
              to="/"
              aria-label="BTI Platform — back to home"
              className="inline-flex items-center justify-center mb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-2xl"
            >
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center transition-opacity hover:opacity-85"
                style={{
                  background: 'linear-gradient(135deg,#1e293b,#0f172a)',
                  boxShadow: '0 4px 20px rgba(15,23,42,0.4)',
                }}
              >
                <Shield size={26} className="text-white" />
              </div>
            </Link>
            <h1
              className="text-2xl font-bold text-white"
              style={{ fontFamily: "'Sora',system-ui,sans-serif" }}
            >
              BTI Platform
            </h1>
            <p className="text-slate-400 text-sm mt-1">Behavioral Threat Intelligence</p>
          </div>

          {/* ── Form card — refined to match Landing design language ── */}
          <div
            className="rounded-2xl overflow-hidden bg-white animate-slide-in"
            style={{
              boxShadow: '0 24px 48px rgba(0,0,0,0.3), 0 8px 16px rgba(0,0,0,0.15)',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            {/* Dark header — same gradient as Landing nav/btn-primary */}
            <div
              className="px-5 py-2.5 flex items-center gap-3"
              style={{
                background: 'linear-gradient(135deg,#0f172a,#1e293b)',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
              }}
            >
              <div
                style={{
                  width: 28, height: 28, borderRadius: 8,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  flexShrink: 0,
                }}
              >
                <Shield size={13} className="text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 13, fontWeight: 700, color: '#fff', lineHeight: 1 }}>Secure Authentication</p>
                <p style={{ fontSize: 10, color: 'rgba(148,163,184,0.9)', marginTop: 3 }}>BTI Platform · Internal Access</p>
              </div>
              <div
                className="flex items-center gap-1.5 px-2 py-0.5 rounded-full shrink-0"
                style={{ background: 'rgba(22,163,74,0.2)', border: '1px solid rgba(22,163,74,0.35)' }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                <span style={{ fontSize: 9, fontWeight: 700, color: '#4ade80', letterSpacing: '.06em' }}>SECURE</span>
              </div>
            </div>

            {/* Form body */}
            <div className="p-4" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
              <div className="mb-3">
                <h2
                  className="text-text-primary"
                  style={{ fontFamily: "'Sora',system-ui,sans-serif", fontSize: 20, fontWeight: 800, letterSpacing: '-.02em', lineHeight: 1.2 }}
                >
                  Welcome back
                </h2>
                <p className="login-hide-short" style={{ fontSize: 14, color: '#94a3b8', marginTop: 4, lineHeight: 1.5 }}>
                  Sign in to your account to continue
                </p>
              </div>

              {error && (
                <div
                  className="flex items-center gap-2 p-3 rounded-lg text-[12px] mb-4"
                  style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}
                >
                  <AlertCircle size={13} className="shrink-0" />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-2.5">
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
                    <span className="label" style={{ marginBottom: 0 }}>Password</span>
                    <button
                      type="button"
                      className="text-xs font-medium text-text-secondary hover:text-text-primary hover:underline transition-colors"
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

                {/* Sign In button — matches Landing hero CTA style */}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 rounded-lg text-sm font-bold text-white transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 focus-visible:ring-offset-1 focus-visible:ring-offset-[#1e293b] py-[9px] px-6"
                  style={{
                    background: 'linear-gradient(135deg,#0f172a,#1e293b)',
                    boxShadow: '0 2px 8px rgba(15,23,42,0.4), inset 0 1px 0 rgba(255,255,255,0.08)',
                  }}
                  onMouseEnter={e => {
                    if (!loading) {
                      e.currentTarget.style.background = 'linear-gradient(135deg,#1e293b,#1e293b)'
                      e.currentTarget.style.boxShadow  = '0 4px 16px rgba(15,23,42,0.5), inset 0 1px 0 rgba(255,255,255,0.08)'
                    }
                  }}
                  onMouseLeave={e => {
                    if (!loading) {
                      e.currentTarget.style.background = 'linear-gradient(135deg,#0f172a,#1e293b)'
                      e.currentTarget.style.boxShadow  = '0 2px 8px rgba(15,23,42,0.4), inset 0 1px 0 rgba(255,255,255,0.08)'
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
              <div className="mt-3 pt-2.5 border-t border-border">
                <p
                  className="mb-1.5 login-hide-short"
                  style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: '#94a3b8' }}
                >
                  Quick Demo Access
                </p>
                <div className="grid grid-cols-2 gap-1 login-grid-short">
                  {DEMO_USERS.map(([email, role, color]) => (
                    <button
                      key={email}
                      onClick={() => setForm({ username: email, password: 'password' })}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg transition-all text-left border border-border hover:border-border-strong hover:bg-bg-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#0f172a]/30"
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

        </div>{/* end card wrapper */}
      </div>{/* end content area */}

    </div>
  )
}
