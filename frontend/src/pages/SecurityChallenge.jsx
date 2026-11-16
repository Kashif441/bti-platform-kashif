import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api from '../api/client'
import { getApiError } from '../utils/format'

const STEPS = { QUESTIONS: 1, TOTP: 2, CONSENT: 3, DONE: 4, COOLDOWN: 5 }

export default function SecurityChallenge() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const emailParam = params.get('email') || ''

  const [step, setStep] = useState(STEPS.QUESTIONS)
  const [email, setEmail] = useState(emailParam)
  const [questions, setQuestions] = useState(null)
  const [answers, setAnswers] = useState({ a1: '', a2: '', a3: '' })
  const [challengeToken, setChallengeToken] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [loading, setLoading] = useState(!!emailParam)
  const [error, setError] = useState('')
  const [cooldownMessage, setCooldownMessage] = useState('')

  const fetchQuestions = useCallback((e) =>
    api.get(`/auth/security-questions?email=${encodeURIComponent(e)}`)
      .then(res => { setQuestions(res.data); setError('') })
      .catch(() => setError('No security questions found for this account. Contact your IT Head.'))
      .finally(() => setLoading(false)), [])

  const loadQuestions = (e) => {
    setError('')
    setLoading(true)
    return fetchQuestions(e)
  }

  useEffect(() => {
    if (emailParam) fetchQuestions(emailParam)
  }, [emailParam, fetchQuestions])

  // Step 1 — submit security question answers
  const submitAnswers = async (ev) => {
    ev.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/answer-security-questions', {
        email,
        answer_1: answers.a1,
        answer_2: answers.a2,
        answer_3: answers.a3,
      })
      setChallengeToken(res.data.challenge_token)
      // If TOTP not set up, skip straight to consent
      setStep(res.data.totp_enabled ? STEPS.TOTP : STEPS.CONSENT)
    } catch (err) {
      setError(getApiError(err, 'Incorrect answers. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  // Step 2 — verify TOTP
  const submitTotp = async (ev) => {
    ev.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.post('/auth/challenge-verify-totp', {
        challenge_token: challengeToken,
        totp_code: totpCode,
      })
      setStep(STEPS.CONSENT)
    } catch (err) {
      setError(getApiError(err, 'Invalid authenticator code. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  // Step 3 — accept consent and reactivate
  const submitConsent = async () => {
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/challenge-complete', {
        challenge_token: challengeToken,
        consent: true,
      })
      if (res.data.cooldown) {
        setCooldownMessage(res.data.message || 'Your account has been reactivated. Please wait 15 minutes before logging in.')
        setStep(STEPS.COOLDOWN)
      } else {
        // Fallback: should not happen with current backend, but handle gracefully
        setStep(STEPS.DONE)
      }
    } catch (err) {
      setError(getApiError(err, 'Something went wrong. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  // ── Step 5: Cooldown ─────────────────────────────────────────────────────────
  if (step === STEPS.COOLDOWN) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="card p-8 w-full max-w-md text-center">
          <div className="text-4xl mb-4">⏳</div>
          <h2 className="text-xl font-semibold text-text-primary mb-2">Account Reactivated</h2>
          <p className="text-text-secondary text-sm mb-6">{cooldownMessage}</p>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800 mb-6">
            You can close this screen and return to log in after 15 minutes.
          </div>
          <button onClick={() => navigate('/login')} className="btn-primary w-full">
            Go to Login
          </button>
        </div>
      </div>
    )
  }

  // ── Step 4: Done ─────────────────────────────────────────────────────────────
  if (step === STEPS.DONE) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="card p-8 w-full max-w-md text-center">
          <div className="text-4xl mb-4">✅</div>
          <h2 className="text-xl font-semibold text-text-primary mb-2">Access Restored</h2>
          <p className="text-text-secondary text-sm mb-6">
            Your identity has been verified and your account is now active.
            Your IT Head has been notified and may review your activity.
          </p>
          <button onClick={() => navigate('/dashboard')} className="btn-primary w-full">
            Go to Dashboard
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary">
      <div className="card p-8 w-full max-w-md">

        {/* Header */}
        <div className="text-center mb-6">
          <div className="text-3xl mb-2">🛡️</div>
          <h1 className="text-xl font-bold text-text-primary">Security Challenge</h1>
          <p className="text-text-secondary text-sm mt-1">
            Your account is suspended. Complete the steps below to restore access.
          </p>
        </div>

        {/* Step indicator */}
        <div className="flex items-center gap-2 mb-6">
          {[
            { n: 1, label: 'Questions' },
            { n: 2, label: 'Authenticator' },
            { n: 3, label: 'Consent' },
          ].map(({ n, label }, i) => (
            <div key={n} className="flex items-center flex-1">
              <div className="flex flex-col items-center flex-1">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold
                  ${step > n ? 'bg-[#0f172a] text-white' : step === n ? 'bg-[#0f172a] text-white ring-4 ring-[#f1f5f9]' : 'bg-gray-200 text-gray-500'}`}>
                  {step > n ? '✓' : n}
                </div>
                <span className="text-[10px] text-text-muted mt-1">{label}</span>
              </div>
              {i < 2 && <div className={`h-0.5 flex-1 mb-4 ${step > n ? 'bg-[#0f172a]' : 'bg-gray-200'}`} />}
            </div>
          ))}
        </div>

        {error && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            {error}
          </div>
        )}

        {/* ── Step 1: Security Questions ─────────────────────────────────────── */}
        {step === STEPS.QUESTIONS && (
          !questions ? (
            <div className="space-y-4">
              <div>
                <label className="label">Your Email</label>
                <input className="input" type="email" value={email}
                  onChange={e => setEmail(e.target.value)} placeholder="you@company.com" />
              </div>
              <button onClick={() => loadQuestions(email)} disabled={loading || !email}
                className="btn-primary w-full">
                {loading ? 'Loading...' : 'Load Security Questions'}
              </button>
            </div>
          ) : (
            <form onSubmit={submitAnswers} className="space-y-4">
              {[
                { q: questions.question_1, key: 'a1' },
                { q: questions.question_2, key: 'a2' },
                { q: questions.question_3, key: 'a3' },
              ].map(({ q, key }) => (
                <div key={key}>
                  <label className="label">{q}</label>
                  <input className="input" type="text" value={answers[key]}
                    onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))}
                    placeholder="Your answer" required />
                </div>
              ))}
              <button type="submit" disabled={loading} className="btn-primary w-full">
                {loading ? 'Verifying...' : 'Verify Answers'}
              </button>
            </form>
          )
        )}

        {/* ── Step 2: TOTP ───────────────────────────────────────────────────── */}
        {step === STEPS.TOTP && (
          <form onSubmit={submitTotp} className="space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800">
              Open Google Authenticator and enter the 6-digit code for your BTI account.
            </div>
            <div>
              <label className="label">Authenticator Code</label>
              <input className="input text-center text-xl tracking-widest font-mono"
                type="text" inputMode="numeric" maxLength={6}
                value={totpCode}
                onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000" required />
            </div>
            <button type="submit" disabled={loading || totpCode.length !== 6}
              className="btn-primary w-full">
              {loading ? 'Verifying...' : 'Verify Code'}
            </button>
          </form>
        )}

        {/* ── Step 3: Consent ────────────────────────────────────────────────── */}
        {step === STEPS.CONSENT && (
          <div className="space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm text-amber-900 space-y-2">
              <p className="font-semibold">Before restoring your access, please acknowledge:</p>
              <ul className="list-disc list-inside space-y-1 text-amber-800">
                <li>Your account was suspended due to a high-risk security event.</li>
                <li>All your activity on this platform is monitored and logged.</li>
                <li>You are personally responsible for all actions taken under your account.</li>
                <li>The IT Head has been notified of this reactivation.</li>
                <li>Your account may be reviewed or re-suspended at any time.</li>
              </ul>
            </div>
            <button onClick={submitConsent} disabled={loading} className="btn-primary w-full">
              {loading ? 'Restoring access...' : 'I Understand — Restore My Access'}
            </button>
          </div>
        )}

        <button onClick={() => navigate('/login')} className="btn-secondary w-full mt-3 text-sm">
          Back to Login
        </button>
      </div>
    </div>
  )
}
