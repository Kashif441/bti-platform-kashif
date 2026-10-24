import { useState } from 'react'
import { FileText, Download, AlertTriangle, Shield, ClipboardList, Loader } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'

const REPORTS = [
  {
    id: 'incidents',
    icon: AlertTriangle,
    color: '#dc2626',
    bg: '#fef2f2',
    title: 'Incident Report',
    description: 'All incidents for the selected time window, including case number, severity, status, and assigned analyst.',
    endpoint: '/reports/incidents/pdf',
    stem: 'bti_incidents',
    hasDays: true,
    defaultDays: 30,
  },
  {
    id: 'alerts',
    icon: Shield,
    color: '#ea580c',
    bg: '#fff7ed',
    title: 'Alert Report',
    description: 'All dispatched alerts with risk band, score, and status. Useful for SOC review meetings.',
    endpoint: '/reports/alerts/pdf',
    stem: 'bti_alerts',
    hasDays: true,
    defaultDays: 7,
  },
  {
    id: 'risk-summary',
    icon: FileText,
    color: '#0f172a',
    bg: '#f1f5f9',
    title: 'Risk Summary',
    description: 'Users currently at HIGH or CRITICAL risk. Snapshot of active threats across the organisation.',
    endpoint: '/reports/risk-summary/pdf',
    stem: 'bti_risk_summary',
    hasDays: false,
  },
  {
    id: 'audit',
    icon: ClipboardList,
    color: '#0891b2',
    bg: '#ecfeff',
    title: 'Audit Log Export',
    description: 'Full tamper-evident audit trail. Suitable for compliance reviews, forensics, and management reporting.',
    endpoint: '/reports/audit/pdf',
    stem: 'bti_audit',
    hasDays: true,
    defaultDays: 30,
  },
]

function ReportCard({ report }) {
  const [days, setDays] = useState(report.defaultDays || 30)
  const [format, setFormat] = useState('pdf')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const Icon = report.icon

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const filename = `${report.stem}_${stamp}.${format}`

  const download = async () => {
    setError('')
    setLoading(true)
    try {
      const params = { format, ...(report.hasDays ? { days } : {}) }
      const res = await api.get(report.endpoint, { params, responseType: 'blob' })
      const mime = format === 'csv' ? 'text/csv' : 'application/pdf'
      const url = window.URL.createObjectURL(new Blob([res.data], { type: mime }))
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      if (err.response?.status === 403) {
        setError('Access denied. Manager or above required.')
      } else {
        setError('Failed to generate report. Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card p-6 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ background: report.bg }}>
          <Icon size={20} style={{ color: report.color }} />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-text-primary">{report.title}</h3>
          <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">{report.description}</p>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Format toggle */}
        <div className="flex rounded-lg border border-border overflow-hidden text-xs">
          {['pdf', 'csv'].map(f => (
            <button
              key={f}
              onClick={() => setFormat(f)}
              className={`px-3 py-1.5 font-semibold uppercase transition-colors ${
                format === f
                  ? 'bg-[#0f172a] text-white'
                  : 'bg-bg-900 text-text-muted hover:text-text-primary'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        {report.hasDays && (
          <div className="flex items-center gap-2">
            <label className="text-xs text-text-muted whitespace-nowrap">Last</label>
            <select
              className="input py-1.5 text-xs"
              value={days}
              onChange={e => setDays(Number(e.target.value))}
            >
              {[7, 14, 30, 60, 90].map(d => (
                <option key={d} value={d}>{d} days</option>
              ))}
            </select>
          </div>
        )}

        <button
          onClick={download}
          disabled={loading}
          className="btn-primary gap-2 py-1.5 px-4 text-sm shrink-0 ml-auto"
        >
          {loading
            ? <><Loader size={14} className="animate-spin" />Generating...</>
            : <><Download size={14} />Download {format.toUpperCase()}</>}
        </button>
      </div>

      {error && (
        <p className="text-xs text-risk-critical bg-risk-critical/10 rounded-lg px-3 py-2">{error}</p>
      )}
    </div>
  )
}

export default function Reports() {
  return (
    <AppLayout title="Reports" subtitle="Incident, alert and compliance reporting">
      <div className="space-y-6">

        {/* Page header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-text-primary">Reports</h1>
            <p className="text-sm text-text-secondary mt-0.5">
              Generate and download reports as PDF or CSV for compliance, auditing, and SOC operations
            </p>
          </div>
        </div>

        {/* Report cards grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {REPORTS.map(report => (
            <ReportCard key={report.id} report={report} />
          ))}
        </div>

        {/* Note */}
        <p className="text-xs text-text-muted">
          Reports are generated from live data. Access restricted to Manager, IT Head, and Admin roles.
        </p>
      </div>
    </AppLayout>
  )
}
