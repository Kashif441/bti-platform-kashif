import { useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import api from '../api/client'
import { getApiError } from '../utils/format'

export default function SetPassword() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') || ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError('Password must be at least 8 characters.')
    if (!/[A-Z]/.test(password)) return setError('Password must contain at least one uppercase letter.')
    if (!/[a-z]/.test(password)) return setError('Password must contain at least one lowercase letter.')
    if (!/\d/.test(password)) return setError('Password must contain at least one digit.')
    if (!/[!@#$%^&*()\-_=+\[\]{}|;:'",.<>?/`~]/.test(password)) return setError('Password must contain at least one special character.')
    if (password !== confirm) return setError('Passwords do not match.')
    if (!token) return setError('Invalid invite link - token missing.')

    setLoading(true)
    try {
      await api.post('/auth/set-password', { token, password })
      setDone(true)
    } catch (err) {
      setError(getApiError(err, 'Failed to set password. The link may have expired.'))
    } finally {
      setLoading(false)
    }
  }

  if (done) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="card p-8 w-full max-w-md text-center">
          <div className="text-4xl mb-4">✅</div>
          <h2 className="text-xl font-semibold text-text-primary mb-2">Password Set!</h2>
          <p className="text-text-secondary text-sm mb-6">
            Your account is now pending admin approval. You will receive an email once approved.
          </p>
          <button onClick={() => navigate('/login')} className="btn-primary w-full">
            Back to Login
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary">
      <div className="card p-8 w-full max-w-md">
        <div className="text-center mb-6">
          <div className="text-3xl mb-2">🔐</div>
          <h1 className="text-2xl font-bold text-text-primary">Set Your Password</h1>
          <p className="text-text-secondary text-sm mt-1">Choose a secure password for your BTI account.</p>
        </div>

        {!token && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            Invalid invite link. Please contact your IT Head.
          </div>
        )}

        {error && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            {error}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">New Password</label>
            <div className="relative">
              <input
                className="input pr-10"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
          <div>
            <label className="label">Confirm Password</label>
            <div className="relative">
              <input
                className="input pr-10"
                type={showConfirm ? 'text' : 'password'}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                placeholder="Repeat your password"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirm(v => !v)}
                aria-label={showConfirm ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
              >
                {showConfirm ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
          <button type="submit" disabled={loading || !token} className="btn-primary w-full">
            {loading ? 'Setting password...' : 'Set Password'}
          </button>
        </form>
      </div>
    </div>
  )
}
