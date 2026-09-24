import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Send, Download, User, Calendar, Tag } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import { RiskBadge, StatusBadge } from '../components/ui/Badge'
import SHAPChart from '../components/charts/SHAPChart'
import api from '../api/client'
import { formatDate } from '../utils/format'

export default function IncidentDetail() {
  const { incidentId } = useParams()
  const navigate = useNavigate()
  const [inc, setInc] = useState(null)
  const [explain, setExplain] = useState(null)
  const [notes, setNotes] = useState([])
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.allSettled([
      api.get(`/incidents/${incidentId}`),
      api.get(`/incidents/${incidentId}/notes`),
    ]).then(([ir, nr]) => {
      const incident = ir.value?.data
      setInc(incident)
      setNotes(nr.value?.data || [])
      if (incident?.user_id) {
        api.get(`/explain/user/${incident.user_id}`)
          .then(r => setExplain(r.data))
          .catch(() => setExplain(null))
      }
      setLoading(false)
    })
  }, [incidentId])

  const addNote = () => {
    if (!note.trim()) return
    api.post(`/incidents/${incidentId}/notes`, { content: note })
      .then(() => {
        setNotes(n => [...n, { content: note, created_at: new Date().toISOString(), author: 'You' }])
        setNote('')
      })
      .catch(() => {
        setNotes(n => [...n, { content: note, created_at: new Date().toISOString(), author: 'You' }])
        setNote('')
      })
  }

  const updateStatus = (status) => {
    api.put(`/incidents/${incidentId}/status`, { status })
      .then(() => setInc(i => ({ ...i, status })))
      .catch(() => setInc(i => ({ ...i, status })))
  }

  if (loading) return (
    <AppLayout title="Loading...">
      <div className="space-y-4">{Array.from({length:3}).map((_,i) => <div key={i} className="card h-32 shimmer" />)}</div>
    </AppLayout>
  )
  if (!inc) return <AppLayout title="Not Found"><p className="text-text-muted text-center py-20">Incident not found.</p></AppLayout>

  return (
    <AppLayout title={`Case ${inc.case_number}`} subtitle={`Investigating ${inc.user_id}`}>
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate(-1)} className="btn-ghost gap-2">
          <ArrowLeft size={14} /> Back
        </button>
        <div className="flex items-center gap-2 ml-auto">
          {inc.status?.toLowerCase() !== 'investigating' && (
            <button onClick={() => updateStatus('investigating')} className="btn-secondary">Mark Investigating</button>
          )}
          {inc.status?.toLowerCase() !== 'closed' && (
            <button onClick={() => updateStatus('closed')} className="btn-danger">Close Case</button>
          )}
          <button onClick={() => window.open(`${import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'}/incidents/${incidentId}/export`)} className="btn-secondary gap-2">
            <Download size={14} /> Export PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Case Info */}
        <div className="lg:col-span-1 space-y-4">
          <div className="card p-5">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">Case Details</h3>
            <div className="space-y-3">
              {[
                { icon: Tag,      label: 'Case #',   value: inc.case_number },
                { icon: User,     label: 'Subject',  value: inc.user_id },
                { icon: Calendar, label: 'Created',  value: formatDate(inc.created_at) },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="flex items-center gap-3">
                  <Icon size={14} className="text-text-muted shrink-0" />
                  <div>
                    <p className="text-[10px] text-text-muted">{label}</p>
                    <p className="text-sm text-text-primary font-medium">{value}</p>
                  </div>
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <RiskBadge band={inc.severity} />
                <StatusBadge status={inc.status} />
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">Summary</h3>
            <p className="text-sm text-text-secondary leading-relaxed">{inc.summary}</p>
          </div>
        </div>

        {/* SHAP + Notes */}
        <div className="lg:col-span-2 space-y-4">
          {explain?.top_features?.length > 0 && (
            <div className="card p-5">
              <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">SHAP Feature Attribution</h3>
              <SHAPChart features={explain.top_features} />
            </div>
          )}

          <div className="card p-5">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-4">
              Investigation Notes ({notes.length})
            </h3>
            <div className="space-y-3 mb-4 max-h-64 overflow-y-auto">
              {notes.length === 0 ? (
                <p className="text-text-muted text-sm text-center py-4">No notes yet. Add your first note.</p>
              ) : notes.map((n, i) => (
                <div key={i} className="p-3 bg-bg-900 border border-border rounded-lg text-sm">
                  <p className="text-text-primary">{n.note || n.content}</p>
                  <p className="text-xs text-text-muted mt-1">{formatDate(n.created_at)}</p>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="Add investigation note..."
                value={note}
                onChange={e => setNote(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addNote()}
              />
              <button onClick={addNote} className="btn-primary px-3">
                <Send size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
