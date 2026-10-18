import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Shield, Eye, EyeOff, AlertCircle } from 'lucide-react'
import api from '../api/client'
import { setAuth } from '../utils/auth'
import { getApiError } from '../utils/format'

export default function Login() {
  const [form, setForm] = useState({ username: '', password: '' })
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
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
      // Fetch full profile for name display in sidebar
      let fullName = ''
      try {
        const me = await api.get('/auth/me', { headers: { Authorization: `Bearer ${data.access_token}` } })
        fullName = me.data?.full_name || ''
      } catch (e) { void e }
      setAuth(data.access_token, {
        email: form.username,
        role: data.role,
        user_id: data.user_id,
        full_name: fullName,
        totp_enabled: data.totp_enabled,
        security_questions_set: data.security_questions_set,
      })
      // First-login onboarding: security questions first, then TOTP
      if (!data.security_questions_set) {
        navigate('/setup-security-questions')
      } else if (data.role === 'employee' && !data.totp_enabled) {
        navigate('/setup-totp')
      } else {
        navigate(data.role === 'employee' ? '/storage' : '/dashboard')
      }
    } catch (err) {
      const detail = getApiError(err, '')
      // Backend signals security challenge with SECURITY_CHALLENGE: prefix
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
    <div className="min-h-screen bg-bg-900 flex items-center justify-center p-4">
      {/* Subtle dot grid background */}
      <div className="absolute inset-0 pointer-events-none"
        style={{ backgroundImage: 'radial-gradient(#ebebeb 1px, transparent 1px)', backgroundSize: '28px 28px' }} />

      <div className="w-full max-w-md animate-slide-in relative">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl mb-4"
            style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)', boxShadow: '0 4px 14px rgba(79,70,229,0.3)' }}>
            <Shield size={28} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold text-text-primary">BTI Platform</h1>
          <p className="text-text-secondary text-sm mt-1">Behavioral Threat Intelligence</p>
        </div>

        {/* Card */}
        <div className="card p-7">
          <h2 className="text-base font-semibold text-text-primary mb-5">Sign in to your account</h2>

          {error && (
            <div className="flex items-center gap-2.5 p-3 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-[#dc2626] text-sm mb-5">
              <AlertCircle size={15} className="shrink-0" />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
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
              <label className="label">Password</label>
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
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full justify-center py-2.5 mt-2"
            >
              {loading ? (
                <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Authenticating...</>
              ) : 'Sign In'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-border">
            <p className="text-xs text-text-muted mb-2">Demo credentials:</p>
            <div className="grid grid-cols-3 gap-1.5 text-xs font-mono">
              {[
                ['admin@bti.local',    'Admin'],
                ['ithead@bti.local',   'IT Head'],
                ['manager@bti.local',  'Manager'],
                ['analyst@bti.local',  'Analyst'],
                ['employee@bti.local', 'Employee'],
              ].map(([email, role]) => (
                <button
                  key={email}
                  onClick={() => setForm({ username: email, password: 'password' })}
                  className="text-left px-2.5 py-1.5 rounded-lg bg-bg-900 hover:bg-bg-800 text-text-muted hover:text-text-secondary transition-colors border border-border"
                >
                  <span className="text-text-secondary font-semibold">{role}</span><br/>{email}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="text-center text-[11px] text-text-muted mt-5">
          Secured by BTI Platform &mdash; Internal Use Only
        </p>
      </div>
    </div>
  )
}
