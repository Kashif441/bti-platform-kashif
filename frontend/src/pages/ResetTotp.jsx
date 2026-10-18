import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import api from '../api/client'
import { getApiError } from '../utils/format'

export default function ResetTotp() {
  const navigate = useNavigate()

  const [step, setStep]           = useState(1) // 1=email+pw, 2=questions, 3=done
  const [email, setEmail]         = useState('')
  const [password, setPassword]   = useState('')
  const [questions, setQuestions] = useState(null)
  const [answers, setAnswers]     = useState(['', '', ''])
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState('')

  // Step 1 → fetch security questions for that email
  const fetchQuestions = async (e) => {
    e.preventDefault()
    setError('')
    if (!email.trim() || !password.trim()) return
    setLoading(true)
    try {
      const res = await api.get(`/auth/security-questions?email=${encodeURIComponent(email)}`)
      setQuestions(res.data)
      setStep(2)
    } catch (err) {
      setError(getApiError(err, 'Could not fetch security questions.'))
    } finally {
      setLoading(false)
    }
  }

  // Step 2 → submit password + answers
  const submitReset = async (e) => {
    e.preventDefault()
    setError('')
    if (answers.some(a => !a.trim())) {
      setError('Please answer all 3 questions.')
      return
    }
    setLoading(true)
    try {
      await api.post('/auth/reset-totp', {
        email,
        password,
        answer_1: answers[0],
        answer_2: answers[1],
        answer_3: answers[2],
      })
      setStep(3)
    } catch (err) {
      setError(getApiError(err, 'Reset failed. Check your answers and try again.'))
    } finally {
      setLoading(false)
    }
  }

  if (step === 3) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="card p-8 w-full max-w-md text-center">
          <div className="text-4xl mb-4">✅</div>
          <h2 className="text-xl font-semibold text-text-primary mb-2">Authenticator Reset</h2>
          <p className="text-text-secondary text-sm mb-2">
            Your Google Authenticator has been unlinked. Your IT Head has been notified.
          </p>
          <p className="text-text-secondary text-sm mb-6">
            Log in again and you will be guided to set up a new authenticator device.
          </p>
          <button onClick={() => navigate('/login')} className="btn-primary w-full">
            Go to Login
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary p-4">
      <div className="card p-8 w-full max-w-md">
        <div className="text-center mb-6">
          <ShieldAlert size={36} className="mx-auto mb-3 text-risk-high" />
          <h1 className="text-xl font-bold text-text-primary">Lost Authenticator?</h1>
          <p className="text-text-secondary text-sm mt-1">
            Verify your identity to unlink Google Authenticator and set up a new device.
          </p>
        </div>

        {error && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={fetchQuestions} className="space-y-4">
            <div>
              <label className="label">Email Address</label>
              <input
                className="input"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@bti.local"
                required
              />
            </div>
            <div>
              <label className="label">Current Password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Your account password"
                required
              />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Checking...' : 'Continue'}
            </button>
            <button type="button" onClick={() => navigate('/login')} className="btn-secondary w-full text-sm">
              Back to Login
            </button>
          </form>
        )}

        {step === 2 && questions && (
          <form onSubmit={submitReset} className="space-y-5">
            <p className="text-text-secondary text-xs">
              Answer your 3 security questions to confirm your identity.
            </p>
            {[questions.question_1, questions.question_2, questions.question_3].map((q, i) => (
              <div key={i} className="space-y-1">
                <label className="label">{q}</label>
                <input
                  className="input"
                  type="text"
                  value={answers[i]}
                  onChange={e => setAnswers(prev => prev.map((a, j) => j === i ? e.target.value : a))}
                  placeholder="Your answer"
                  required
                />
              </div>
            ))}
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Verifying...' : 'Reset Authenticator'}
            </button>
            <button type="button" onClick={() => { setStep(1); setError('') }} className="btn-secondary w-full text-sm">
              Back
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
