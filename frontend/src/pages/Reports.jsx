import { useState } from 'react'
import { FileText, Download, AlertTriangle, Shield, ClipboardList, Loader } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import api from '../api/client'

const REPORTS = [
  {
    id: 'incidents-pdf',
    icon: AlertTriangle,
    color: '#dc2626',
    bg: '#fef2f2',
    title: 'Incident Report',
    description: 'All incidents for the selected time window, including case number, severity, status, and assigned analyst.',
    endpoint: '/reports/incidents/pdf',
    filename: 'bti_incidents.pdf',
    type: 'pdf',
    hasDays: true,
    defaultDays: 30,
  },
  {
    id: 'alerts-pdf',
    icon: Shield,
    color: '#ea580c',
    bg: '#fff7ed',
    title: 'Alert Report',
    description: 'All dispatched alerts with risk band, score, and status. Useful for SOC review meetings.',
    endpoint: '/reports/alerts/pdf',
    filename: 'bti_alerts.pdf',
    type: 'pdf',
    hasDays: true,
    defaultDays: 7,
  },
  {
    id: 'risk-summary-pdf',
    icon: FileText,
    color: '#4f46e5',
    bg: '#eef2ff',
    title: 'Risk Summary',
    description: 'Current open HIGH and CRITICAL alerts grouped by user. Snapshot of active threats across the organisation.',
    endpoint: '/reports/risk-summary/pdf',
    filename: 'bti_risk_summary.pdf',
    type: 'pdf',
    hasDays: false,
  },
  {
    id: 'audit-pdf',
    icon: ClipboardList,
    color: '#0891b2',
    bg: '#ecfeff',
    title: 'Audit Log Export',
    description: 'Full audit trail as a formatted PDF. Suitable for compliance reviews, forensics, and management reporting.',
    endpoint: '/reports/audit/pdf',
    filename: 'bti_audit.pdf',
    type: 'pdf',
    hasDays: true,
    defaultDays: 30,
  },
]

function ReportCard({ report }) {
  const [days, setDays] = useState(report.defaultDays || 30)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const Icon = report.icon

  const download = async () => {
    setError('')
    setLoading(true)
    try {
      const params = report.hasDays ? { days } : {}
      const res = await api.get(report.endpoint, {
        params,
        responseType: 'blob',
      })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const a = document.createElement('a')
      a.href = url
      a.download = report.filename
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
        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full uppercase"
          style={{ background: report.bg, color: report.color }}>
          {report.type}
        </span>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3">
        {report.hasDays && (
          <div className="flex items-center gap-2 flex-1">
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
        {!report.hasDays && <div className="flex-1" />}
        <button
          onClick={download}
          disabled={loading}
          className="btn-primary gap-2 py-1.5 px-4 text-sm shrink-0"
        >
          {loading
            ? <><Loader size={14} className="animate-spin" />Generating...</>
            : <><Download size={14} />Download</>}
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
    <AppLayout>
      <div className="space-y-6">
        {/* Page header */}
        <div>
          <h1 className="text-xl font-bold text-text-primary">Reports</h1>
          <p className="text-text-secondary text-sm mt-1">
            Generate and download PDF and CSV reports for incidents, alerts, risk summaries, and audit logs.
          </p>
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
