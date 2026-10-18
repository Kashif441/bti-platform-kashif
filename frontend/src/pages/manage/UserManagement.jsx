import { useState, useEffect, useRef } from 'react'
import { Plus, ShieldOff, ShieldCheck, Send, CheckCircle, XCircle, Clock, AlertTriangle, RefreshCw } from 'lucide-react'
import AppLayout from '../../components/layout/AppLayout'
import PageHeader from '../../components/ui/PageHeader'
import { Table, Th, Td, Tr } from '../../components/ui/Table'
import { StatusBadge } from '../../components/ui/Badge'
import EmptyState from '../../components/ui/EmptyState'
import { getRoleLabel, getRoleColor, getUser } from '../../utils/auth'
import api from '../../api/client'
import { formatDate, getApiError } from '../../utils/format'

const ROLES = ['employee', 'analyst', 'team_lead', 'manager', 'it_head', 'admin']

const STATUS_LABEL = {
  active:           { label: 'Active',            cls: 'badge-low' },
  pending_invite:   { label: 'Setup Pending',       cls: 'badge-medium' },
  pending_approval: { label: 'Pending Approval',   cls: 'badge-purple' },
  suspended:        { label: 'Suspended',          cls: 'badge-critical' },
  under_review:     { label: 'Under Review',       cls: 'badge-medium' },
  suspicious:       { label: 'Suspicious',         cls: 'badge-critical' },
}

function AccountStatusBadge({ status }) {
  const s = STATUS_LABEL[status] || { label: status, cls: 'badge-blue' }
  return <span className={`badge ${s.cls}`}>{s.label}</span>
}

// ── Countdown timer component ────────────────────────────────────────────────
function Countdown({ minutesLeft }) {
  const [secs, setSecs] = useState(Math.max(0, Math.round(minutesLeft * 60)))
  const ref = useRef(null)
  useEffect(() => {
    ref.current = setInterval(() => setSecs(s => Math.max(0, s - 1)), 1000)
    return () => clearInterval(ref.current)
  }, [])
  const m = Math.floor(secs / 60)
  const s = secs % 60
  const urgent = secs < 120
  return (
    <span className={`font-mono font-bold text-sm ${urgent ? 'text-risk-critical' : 'text-risk-medium'}`}>
      {m}:{String(s).padStart(2, '0')}
    </span>
  )
}

export default function UserManagement() {
  const me = getUser()
  const isAdmin = me?.role === 'admin'
  const isItHead = me?.role === 'it_head' || isAdmin

  const [users, setUsers] = useState([])
  const [pending, setPending] = useState([])           // admin: pending_approval
  const [reactivations, setReactivations] = useState([]) // it_head: under_review
  const [suspensionAlerts, setSuspensionAlerts] = useState([]) // it_head: countdown
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ full_name: '', email: '', role: 'analyst' })
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState('')

  const notify = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3000) }

  const fetchUsers = () =>
    api.get('/users').then(r => setUsers(r.data || [])).catch(() => setUsers([]))

  const fetchPending = () => {
    if (!isAdmin) return
    api.get('/users/pending-approval').then(r => setPending(r.data || [])).catch(() => setPending([]))
  }

  const fetchReactivations = () => {
    if (!isItHead) return
    api.get('/users/pending-reactivation').then(r => setReactivations(r.data || [])).catch(() => setReactivations([]))
  }

  const fetchSuspensionAlerts = () => {
    if (!isItHead) return
    api.get('/users/pending-suspension').then(r => setSuspensionAlerts(r.data || [])).catch(() => setSuspensionAlerts([]))
  }

  useEffect(() => {
    Promise.all([
      api.get('/users').then(r => setUsers(r.data || [])),
      isAdmin ? api.get('/users/pending-approval').then(r => setPending(r.data || [])) : Promise.resolve(),
      isItHead ? api.get('/users/pending-reactivation').then(r => setReactivations(r.data || [])) : Promise.resolve(),
      isItHead ? api.get('/users/pending-suspension').then(r => setSuspensionAlerts(r.data || [])) : Promise.resolve(),
    ]).finally(() => setLoading(false))
    // Refresh suspension alerts every 30s
    const interval = setInterval(fetchSuspensionAlerts, 30000)
    return () => clearInterval(interval)
  }, [])

  const sendInvite = () => {
    if (!form.full_name || !form.email) return notify('Fill in name and email.')
    setSaving(true)
    api.post('/users', form)
      .then(() => {
        setShowForm(false)
        setForm({ full_name: '', email: '', role: 'analyst' })
        fetchUsers()
        notify(`User created — setup link sent to ${form.email}`)
      })
      .catch(err => notify(getApiError(err, 'Failed to create user.')))
      .finally(() => setSaving(false))
  }

  const resendInvite = (user) => {
    api.post('/auth/resend-invite', { user_id: user.id })
      .then(() => { fetchUsers(); notify(`Invite resent to ${user.email}`) })
      .catch(err => notify(getApiError(err, 'Failed.')))
  }

  const approveUser = (user) => {
    api.post('/auth/approve-user', { user_id: user.id })
      .then(() => { fetchUsers(); fetchPending(); notify(`${user.full_name} approved.`) })
      .catch(err => notify(getApiError(err, 'Failed.')))
  }

  const rejectUser = (user) => {
    api.post('/auth/reject-user', { user_id: user.id, reason: 'Rejected by admin' })
      .then(() => { fetchUsers(); fetchPending(); notify(`${user.full_name} rejected.`) })
      .catch(err => notify(getApiError(err, 'Failed.')))
  }

  const reactivateUser = (user) => {
    api.post('/auth/reactivate-user', { user_id: user.id })
      .then(() => { fetchUsers(); fetchReactivations(); notify(`${user.full_name} reactivated.`) })
      .catch(err => notify(getApiError(err, 'Failed.')))
  }

  const suspendNow = (userId, fullName) => {
    api.put(`/users/${userId}/suspend`, { reason: 'Manual suspension by IT Head — HIGH/CRITICAL alert' })
      .then(() => { fetchUsers(); fetchSuspensionAlerts(); notify(`${fullName} suspended.`) })
      .catch(err => notify(getApiError(err, 'Failed.')))
  }

  const toggleSuspend = (user) => {
    const req = user.is_suspended
      ? api.put(`/users/${user.id}/reinstate`, { reason: 'Manual action' })
      : api.put(`/users/${user.id}/suspend`, { reason: 'Manual action' })
    req.then(() => fetchUsers()).catch(() => fetchUsers())
  }

  return (
    <AppLayout title="User Management" subtitle="Manage accounts and roles">
      {toast && (
        <div className="fixed bottom-4 right-4 bg-bg-card border border-border rounded-lg px-4 py-3 text-sm text-text-primary shadow-lg z-50">
          {toast}
        </div>
      )}

      <PageHeader
        title="User Management"
        subtitle={`${users.length} users registered`}
        actions={
          isItHead && (
            <button onClick={() => setShowForm(v => !v)} className="btn-primary gap-2">
              <Plus size={14} /> Create User
            </button>
          )
        }
      />

      {/* ── Create User form (IT Head / Admin only) ─────────────────────────── */}
      {showForm && (
        <div className="card p-5 mb-4 animate-slide-in">
          <h3 className="text-sm font-semibold text-text-primary mb-4">Create New User</h3>
          <p className="text-xs text-text-secondary mb-3">
            A setup link will be emailed to the user so they can set their own password.
            Admin must then approve the account before they can log in.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="label">Full Name</label>
              <input className="input" value={form.full_name}
                onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))}
                placeholder="Jane Smith" />
            </div>
            <div>
              <label className="label">Email</label>
              <input className="input" type="email" value={form.email}
                onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                placeholder="jane@company.com" />
            </div>
            <div>
              <label className="label">Role</label>
              <select className="input" value={form.role}
                onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
                {ROLES.map(r => <option key={r} value={r}>{getRoleLabel(r)}</option>)}
              </select>
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={sendInvite} disabled={saving} className="btn-primary gap-2">
              <Plus size={14} /> {saving ? 'Creating...' : 'Create User'}
            </button>
            <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      {/* ── Pending approval panel (Admin only) ────────────────────────────── */}
      {isAdmin && pending.length > 0 && (
        <div className="card mb-4">
          <div className="p-4 border-b border-border flex items-center gap-2">
            <Clock size={16} className="text-risk-medium" />
            <h3 className="text-sm font-semibold text-text-primary">
              Pending Approval ({pending.length})
            </h3>
          </div>
          <Table minWidth="600px">
            <thead><tr className="border-b border-border">
              <Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Actions</Th>
            </tr></thead>
            <tbody>
              {pending.map(u => (
                <Tr key={u.id}>
                  <Td><span className="font-medium">{u.full_name}</span></Td>
                  <Td><span className="font-mono text-xs text-text-secondary">{u.email}</span></Td>
                  <Td><span className={getRoleColor(u.role)}>{getRoleLabel(u.role)}</span></Td>
                  <Td><AccountStatusBadge status={u.account_status} /></Td>
                  <Td>
                    <div className="flex gap-2">
                      <button onClick={() => approveUser(u)}
                        className="btn-ghost p-1.5 gap-1 text-xs text-risk-low">
                        <CheckCircle size={13} /> Approve
                      </button>
                      <button onClick={() => rejectUser(u)}
                        className="btn-ghost p-1.5 gap-1 text-xs text-risk-critical">
                        <XCircle size={13} /> Reject
                      </button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      {/* ── Suspension countdown panel (IT Head / Admin) ───────────────────── */}
      {isItHead && suspensionAlerts.length > 0 && (
        <div className="card mb-4 border border-risk-critical/30">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-risk-critical" />
              <h3 className="text-sm font-semibold text-text-primary">
                Suspension Required ({suspensionAlerts.length})
              </h3>
            </div>
            <button onClick={fetchSuspensionAlerts} className="btn-ghost p-1">
              <RefreshCw size={13} />
            </button>
          </div>
          <Table minWidth="650px">
            <thead><tr className="border-b border-border">
              <Th>User</Th><Th>Incident</Th><Th>Severity</Th><Th>Time Until Auto-Suspend</Th><Th>Action</Th>
            </tr></thead>
            <tbody>
              {suspensionAlerts.map(a => (
                <Tr key={a.incident_id}>
                  <Td>
                    <div>
                      <span className="font-medium">{a.full_name}</span>
                      <p className="text-xs text-text-secondary font-mono">{a.email}</p>
                    </div>
                  </Td>
                  <Td><span className="font-mono text-xs">{a.case_number}</span></Td>
                  <Td>
                    <span className={`badge ${a.severity === 'CRITICAL' ? 'badge-critical' : 'badge-medium'}`}>
                      {a.severity}
                    </span>
                  </Td>
                  <Td><Countdown minutesLeft={a.auto_suspend_in_minutes} /></Td>
                  <Td>
                    <button
                      onClick={() => suspendNow(a.user_id, a.full_name)}
                      className="btn-ghost p-1.5 gap-1 text-xs text-risk-critical font-semibold border border-risk-critical/30 rounded">
                      <ShieldOff size={13} /> Suspend Now
                    </button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      {/* ── Reactivation panel (IT Head / Admin) ───────────────────────────── */}
      {isItHead && reactivations.length > 0 && (
        <div className="card mb-4">
          <div className="p-4 border-b border-border flex items-center gap-2">
            <ShieldCheck size={16} className="text-risk-low" />
            <h3 className="text-sm font-semibold text-text-primary">
              Suspended Accounts ({reactivations.length})
            </h3>
          </div>
          <Table minWidth="600px">
            <thead><tr className="border-b border-border">
              <Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Actions</Th>
            </tr></thead>
            <tbody>
              {reactivations.map(u => (
                <Tr key={u.id}>
                  <Td><span className="font-medium">{u.full_name}</span></Td>
                  <Td><span className="font-mono text-xs text-text-secondary">{u.email}</span></Td>
                  <Td><span className={getRoleColor(u.role)}>{getRoleLabel(u.role)}</span></Td>
                  <Td>
                    <button onClick={() => reactivateUser(u)}
                      className="btn-ghost p-1.5 gap-1 text-xs text-risk-low">
                      <ShieldCheck size={13} /> Reactivate
                    </button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      {/* ── All users table ─────────────────────────────────────────────────── */}
      <div className="card">
        {loading
          ? <div className="p-6 space-y-2">{Array.from({ length: 5 }).map((_, i) =>
              <div key={i} className="h-10 shimmer rounded" />)}</div>
          : users.length === 0
            ? <EmptyState icon="👥" title="No users" message="Create the first user." />
            : (
              <Table minWidth="700px">
                <thead><tr className="border-b border-border">
                  <Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Account Status</Th>
                  <Th>Created</Th><Th>Actions</Th>
                </tr></thead>
                <tbody>
                  {users.map(u => (
                    <Tr key={u.id}>
                      <Td><span className="font-medium">{u.full_name}</span></Td>
                      <Td><span className="font-mono text-xs text-text-secondary">{u.email}</span></Td>
                      <Td><span className={getRoleColor(u.role)}>{getRoleLabel(u.role)}</span></Td>
                      <Td><AccountStatusBadge status={u.account_status || (u.is_suspended ? 'suspended' : 'active')} /></Td>
                      <Td><span className="text-text-muted text-xs">{formatDate(u.created_at)}</span></Td>
                      <Td>
                        <div className="flex gap-1">
                          {u.account_status === 'pending_invite' && isItHead && (
                            <button onClick={() => resendInvite(u)}
                              className="btn-ghost p-1.5 gap-1 text-xs text-text-secondary">
                              <Send size={13} /> Resend Link
                            </button>
                          )}
                          {['active', 'suspended', 'suspicious'].includes(u.account_status) && (
                            <button onClick={() => toggleSuspend(u)}
                              className={`btn-ghost p-1.5 gap-1 text-xs ${u.is_suspended ? 'text-risk-low' : 'text-risk-critical'}`}>
                              {u.is_suspended
                                ? <><ShieldCheck size={13} /> Reinstate</>
                                : <><ShieldOff size={13} /> Suspend</>}
                            </button>
                          )}
                        </div>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )
        }
      </div>
    </AppLayout>
  )
}
