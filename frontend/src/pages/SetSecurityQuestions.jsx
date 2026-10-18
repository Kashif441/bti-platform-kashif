import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import api from '../api/client'
import { getUser } from '../utils/auth'
import { getApiError } from '../utils/format'

const PRESET_QUESTIONS = [
  "What was the name of your first pet?",
  "What city were you born in?",
  "What is your mother's maiden name?",
  "What was the name of your primary school?",
  "What was your childhood nickname?",
  "What is the name of the street you grew up on?",
]

function QuestionRow({ index, question, answer, onQChange, onAChange }) {
  return (
    <div className="space-y-2">
      <label className="label">Security Question {index + 1}</label>
      <select className="input" value={question} onChange={e => onQChange(e.target.value)}>
        <option value="">— Select a question —</option>
        {PRESET_QUESTIONS.map(q => <option key={q} value={q}>{q}</option>)}
      </select>
      <input
        className="input"
        type="text"
        value={answer}
        onChange={e => onAChange(e.target.value)}
        placeholder="Your answer (case-insensitive)"
      />
    </div>
  )
}

export default function SetSecurityQuestions() {
  const navigate = useNavigate()
  const user = getUser()

  const [rows, setRows] = useState([
    { q: '', a: '' },
    { q: '', a: '' },
    { q: '', a: '' },
  ])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const setQ = (i, val) => setRows(r => r.map((x, j) => j === i ? { ...x, q: val } : x))
  const setA = (i, val) => setRows(r => r.map((x, j) => j === i ? { ...x, a: val } : x))

  const submit = async (e) => {
    e.preventDefault()
    setError('')

    for (let i = 0; i < 3; i++) {
      if (!rows[i].q) return setError(`Please select a question for Question ${i + 1}.`)
      if (!rows[i].a.trim()) return setError(`Please provide an answer for Question ${i + 1}.`)
    }

    const unique = new Set(rows.map(r => r.q))
    if (unique.size < 3) return setError('Please choose 3 different questions.')

    setLoading(true)
    try {
      await api.post('/auth/set-security-questions', {
        question_1: rows[0].q, answer_1: rows[0].a,
        question_2: rows[1].q, answer_2: rows[1].a,
        question_3: rows[2].q, answer_3: rows[2].a,
      })
      // Update local user cache
      const stored = JSON.parse(localStorage.getItem('bti_user') || '{}')
      localStorage.setItem('bti_user', JSON.stringify({ ...stored, security_questions_set: true }))
      // Employees still need TOTP setup before they can access the vault
      if (user?.role === 'employee' && !stored.totp_enabled) {
        navigate('/setup-totp')
      } else {
        navigate(user?.role === 'employee' ? '/storage' : '/dashboard')
      }
    } catch (err) {
      setError(getApiError(err, 'Failed to save security questions.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary p-4">
      <div className="card p-8 w-full max-w-lg">
        <div className="text-center mb-6">
          <ShieldCheck size={36} className="mx-auto mb-3 text-risk-low" />
          <h1 className="text-xl font-bold text-text-primary">Set Security Questions</h1>
          <p className="text-text-secondary text-sm mt-1">
            These will be used to verify your identity if your account is ever suspended.
            Answers are case-insensitive and stored securely.
          </p>
        </div>

        {error && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            {error}
          </div>
        )}

        <form onSubmit={submit} className="space-y-5">
          {rows.map((row, i) => (
            <QuestionRow
              key={i}
              index={i}
              question={row.q}
              answer={row.a}
              onQChange={v => setQ(i, v)}
              onAChange={v => setA(i, v)}
            />
          ))}

          <div className="pt-2">
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Saving...' : 'Save Security Questions'}
            </button>
            <button type="button" onClick={() => navigate(user?.role === 'employee' ? '/storage' : '/dashboard')}
              className="btn-secondary w-full mt-2 text-sm">
              Skip for now
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
