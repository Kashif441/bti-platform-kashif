import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import api from '../api/client'
import { getUser } from '../utils/auth'
import { getApiError } from '../utils/format'

export default function TotpSetup() {
  const navigate = useNavigate()
  const user = getUser()
  const [totpUri, setTotpUri] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    api.post('/auth/setup-totp')
      .then(res => {
        setTotpUri(res.data.totp_uri)
        return QRCode.toDataURL(res.data.totp_uri)
      })
      .then(url => setQrDataUrl(url))
      .catch(() => setError('Failed to generate QR code. Please refresh.'))
      .finally(() => setLoading(false))
  }, [])

  const confirm = async (e) => {
    e.preventDefault()
    setError('')
    setConfirming(true)
    try {
      await api.post('/auth/confirm-totp', { code })
      // Update local cache so login redirect won't loop back here
      const stored = JSON.parse(localStorage.getItem('bti_user') || '{}')
      localStorage.setItem('bti_user', JSON.stringify({ ...stored, totp_enabled: true }))
      setDone(true)
    } catch (err) {
      setError(getApiError(err, 'Invalid code. Please try again.'))
    } finally {
      setConfirming(false)
    }
  }

  if (done) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="card p-8 w-full max-w-md text-center">
          <div className="text-4xl mb-4">✅</div>
          <h2 className="text-xl font-semibold text-text-primary mb-2">Google Authenticator Linked!</h2>
          <p className="text-text-secondary text-sm mb-6">
            Your account is now protected by two-factor authentication.
            You will need your phone to log in from now on.
          </p>
          <button onClick={() => navigate(user?.role === 'employee' ? '/storage' : '/dashboard')} className="btn-primary w-full">
            {user?.role === 'employee' ? 'Go to Vault' : 'Go to Dashboard'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary">
      <div className="card p-8 w-full max-w-md">
        <div className="text-center mb-6">
          <div className="text-3xl mb-2">📱</div>
          <h1 className="text-xl font-bold text-text-primary">Set Up Google Authenticator</h1>
          <p className="text-text-secondary text-sm mt-1">
            Scan the QR code with your Google Authenticator app to secure your vault.
          </p>
        </div>

        {error && (
          <div className="bg-risk-critical/10 border border-risk-critical text-risk-critical rounded-lg p-3 text-sm mb-4">
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-48 shimmer rounded-lg mb-4" />
        ) : qrDataUrl ? (
          <div className="flex justify-center mb-6">
            <img src={qrDataUrl} alt="TOTP QR Code" className="w-48 h-48 rounded-lg border border-border" />
          </div>
        ) : null}

        <div className="bg-bg-800 rounded-lg p-4 mb-6 text-xs text-text-secondary space-y-1">
          <p className="font-semibold text-text-primary">Steps:</p>
          <p>1. Open <strong>Google Authenticator</strong> on your phone</p>
          <p>2. Tap <strong>+</strong> → <strong>Scan QR code</strong></p>
          <p>3. Scan the QR code above</p>
          <p>4. Enter the 6-digit code below to confirm</p>
        </div>

        <form onSubmit={confirm} className="space-y-4">
          <div>
            <label className="label">6-Digit Code from App</label>
            <input
              className="input text-center text-2xl tracking-widest font-mono"
              type="text"
              maxLength={6}
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              required
            />
          </div>
          <button type="submit" disabled={confirming || code.length !== 6} className="btn-primary w-full">
            {confirming ? 'Verifying...' : 'Confirm Setup'}
          </button>
        </form>
      </div>
    </div>
  )
}
