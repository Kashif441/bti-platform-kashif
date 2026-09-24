import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import AppLayout from '../components/layout/AppLayout'
import PageHeader from '../components/ui/PageHeader'
import { Table, Th, Td, Tr } from '../components/ui/Table'
import { RiskBadge, StatusBadge } from '../components/ui/Badge'
import EmptyState from '../components/ui/EmptyState'
import api from '../api/client'
import { formatDate } from '../utils/format'

const FILTERS = ['ALL', 'OPEN', 'INVESTIGATING', 'CLOSED']

export default function Incidents() {
  const [incidents, setIncidents] = useState([])
  const [filter, setFilter] = useState('ALL')
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  const fetchIncidents = () => {
    api.get('/incidents')
      .then(r => setIncidents(r.data || []))
      .catch(() => setIncidents([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchIncidents() }, [])

  const filtered = filter === 'ALL' ? incidents : incidents.filter(i => i.status?.toUpperCase() === filter)

  return (
    <AppLayout title="Incident Management" subtitle="Case tracking and forensic investigation">
      <PageHeader
        title="Incident Cases"
        subtitle={`${incidents.length} total cases`}
        actions={
          <div className="flex gap-1 bg-bg-800 border border-border rounded-lg p-1">
            {FILTERS.map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  filter === f ? 'bg-accent-blue text-white' : 'text-text-muted hover:text-text-primary'
                }`}>{f}</button>
            ))}
          </div>
        }
      />
      <div className="card">
        {loading ? (
          <div className="p-6 space-y-3">{Array.from({length:5}).map((_,i) => <div key={i} className="h-10 shimmer rounded" />)}</div>
        ) : filtered.length === 0 ? (
          <EmptyState icon="📁" title="No incidents" message={`No ${filter !== 'ALL' ? filter.toLowerCase() : ''} incidents found.`} />
        ) : (
          <Table minWidth="700px">
            <thead>
              <tr className="border-b border-border">
                <Th>Case #</Th><Th>User</Th><Th>Severity</Th><Th>Status</Th><Th>Risk Score</Th><Th>Assigned</Th><Th>Created</Th><Th></Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(inc => (
                <Tr key={inc.id} onClick={() => navigate(`/incidents/${inc.id}`)}>
                  <Td><span className="font-mono text-accent-blue text-xs">{inc.case_number}</span></Td>
                  <Td><span className="font-medium">{inc.user_id}</span></Td>
                  <Td><RiskBadge band={inc.severity} /></Td>
                  <Td><StatusBadge status={inc.status} /></Td>
                  <Td><span className="text-text-secondary">{inc.risk_score?.toFixed(0)}/100</span></Td>
                  <Td><span className="text-text-muted text-xs">{inc.assigned_to || '—'}</span></Td>
                  <Td><span className="text-text-muted text-xs">{formatDate(inc.created_at)}</span></Td>
                  <Td><ChevronRight size={14} className="text-text-muted" /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </AppLayout>
  )
}
