import { useState, useEffect, useRef, useCallback } from 'react'
import { Plus, ShieldOff, ShieldCheck, Send, CheckCircle, XCircle, Clock, AlertTriangle, Search, Users, X } from 'lucide-react'
import AppLayout from '../../components/layout/AppLayout'
import { Card, StatTile, Empty, Banner, Segmented } from '../../components/ui/Surface'
import { apiError } from '../../utils/ui'
import { getRoleLabel, getUser } from '../../utils/auth'
import api from '../../api/client'
import { formatDate } from '../../utils/format'

const ROLES = ['employee', 'analyst', 'it_head', 'admin']

const DUMMY_USERS = [
  { id: 1, full_name: 'James Mason',   email: 'admin@bti.local',          role: 'admin',    status: 'active',    created_at: '2026-10-01T09:00:00Z' },
  { id: 2, full_name: 'Sarah Chen',    email: 'it_head@bti.local',        role: 'it_head',  status: 'active',    created_at: '2026-10-01T09:00:00Z' },
  { id: 3, full_name: 'Alex Torres',   email: 'analyst@bti.local',        role: 'analyst',  status: 'active',    created_at: '2026-10-02T10:00:00Z' },
  { id: 4, full_name: 'Jordan Kim',    email: 'jtm0223@company.local',    role: 'employee', status: 'active',    created_at: '2026-10-05T08:30:00Z' },
  { id: 5, full_name: 'Riley Brown',   email: 'rkb0871@company.local',    role: 'employee', status: 'suspended', created_at: '2026-10-05T08:30:00Z' },
  { id: 6, full_name: 'Sam Peters',    email: 'slp1142@company.local',    role: 'employee', status: 'active',    created_at: '2026-10-06T09:15:00Z' },
  { id: 7, full_name: 'Amy Kwon',      email: 'akw3309@company.local',    role: 'employee', status: 'active',    created_at: '2026-10-08T10:00:00Z' },
  { id: 8, full_name: 'David McClure', email: 'dmc0554@company.local',    role: 'employee', status: 'under_review', created_at: '2026-10-10T11:00:00Z' },
]
const RANK = Object.fromEntries(ROLES.map((r, i) => [r, i]))

const STATUS = {
  active:           { label: 'Active',            color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  pending_invite:   { label: 'Setup pending',     color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  pending_approval: { label: 'Awaiting approval', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' },
  suspended:        { label: 'Suspended',         color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  under_review:     { label: 'Under review',      color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  suspicious:       { label: 'Suspicious',        color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
}

function Pill({ status }) {
  const s = STATUS[status] || { label: status, color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' }
  return <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap" style={{ color: s.color, background: s.bg, border: `1px solid ${s.border}` }}>{s.label}</span>
}

function Countdown({ minutesLeft }) {
  const [secs, setSecs] = useState(Math.max(0, Math.round(minutesLeft * 60)))
  const ref = useRef(null)
  useEffect(() => {
    ref.current = setInterval(() => setSecs(s => Math.max(0, s - 1)), 1000)
    return () => clearInterval(ref.current)
  }, [])
  return (
    <span className="font-mono font-bold text-sm" style={{ color: secs < 120 ? '#dc2626' : '#b45309' }}>
      {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
    </span>
  )
}

const ActionBtn = ({ onClick, color, bg, border, icon: Icon, children, disabled }) => (
  <button onClick={onClick} disabled={disabled}
    className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border disabled:opacity-50"
    style={{ color, background: bg, borderColor: border }}>
    <Icon size={12} />{children}
  </button>
)

export default function UserManagement() {
  const stored = getUser()
  const me = stored ? { ...stored, id: stored.user_id ?? stored.id } : null
  const isAdmin  = me?.role === 'admin'
  const isItHead = me?.role === 'it_head' || isAdmin

  const [users, setUsers]             = useState([])
  const [pending, setPending]         = useState([])
  const [reactivations, setReact]     = useState([])
  const [suspensions, setSuspensions] = useState([])
  const [departments, setDepartments] = useState([])
  const [loading, setLoading]         = useState(true)
  const [showForm, setShowForm]       = useState(false)
  const [form, setForm]               = useState({ full_name: '', email: '', role: 'analyst', department_id: '' })
  const [saving, setSaving]           = useState(false)
  const [busyId, setBusyId]           = useState(null)
  const [search, setSearch]           = useState('')
  const [filter, setFilter]           = useState('all')
  const [msg, setMsg]                 = useState(null)

  const say = (kind, text) => setMsg({ kind, text })

  const load = useCallback(() => {
    const calls = [api.get('/users').then(r => setUsers(r.data?.length ? r.data : DUMMY_USERS)).catch(() => setUsers(DUMMY_USERS))]
    if (isAdmin) calls.push(api.get('/users/pending-approval').then(r => setPending(r.data || [])))
    if (isItHead) {
      calls.push(api.get('/users/pending-reactivation').then(r => setReact(r.data || [])))
      calls.push(api.get('/users/pending-suspension').then(r => setSuspensions(r.data || [])))
      calls.push(api.get('/departments').then(r => setDepartments(r.data || [])).catch(() => setDepartments([])))
    }
    return Promise.all(calls).catch(e => say('error', apiError(e, 'Could not load users.'))).finally(() => setLoading(false))
  }, [isAdmin, isItHead])

  useEffect(() => {
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [load])

  const act = (id, request, success) => {
    setBusyId(id)
    request()
      .then(() => { say('success', success); load() })
      .catch(e => say('error', apiError(e, 'The action failed.')))
      .finally(() => setBusyId(null))
  }

  const create = () => {
    if (!form.full_name.trim() || !form.email.trim()) { say('error', 'Name and email are required.'); return }
    setSaving(true)
    const payload = { ...form, full_name: form.full_name.trim(), email: form.email.trim() }
    if (payload.department_id) payload.department_id = Number(payload.department_id)
    else delete payload.department_id
    api.post('/users', payload)
      .then(() => { say('success', `Account created. A setup link was sent to ${form.email}.`); setShowForm(false); setForm({ full_name: '', email: '', role: 'analyst', department_id: '' }); load() })
      .catch(e => say('error', apiError(e, 'Could not create the user.')))
      .finally(() => setSaving(false))
  }

  const addDepartment = () => {
    const name = window.prompt('New department name:')
    if (!name || !name.trim()) return
    api.post('/departments', { name: name.trim() })
      .then(r => { setDepartments(ds => [...ds, r.data]); setForm(f => ({ ...f, department_id: String(r.data.id) })) })
      .catch(e => say('error', apiError(e, 'Could not create the department.')))
  }

  const suspend = (u) => {
    const reason = window.prompt(`Reason for suspending ${u.full_name || u.email} (at least 10 characters):`)
    if (reason == null) return
    if (reason.trim().length < 10) { say('error', 'The reason must be at least 10 characters.'); return }
    act(u.id ?? u.user_id, () => api.put(`/users/${u.id ?? u.user_id}/suspend`, { reason: reason.trim() }), `${u.full_name} suspended.`)
  }
  const reinstate = (u) => {
    if (!window.confirm(`Reinstate ${u.full_name}? They will be able to log in again.`)) return
    act(u.id, () => api.put(`/users/${u.id}/reinstate`, { reason: `Reinstated by ${me?.email}` }), `${u.full_name} reinstated.`)
  }
  const reject = (u) => {
    if (!window.confirm(`Reject ${u.full_name}'s account request?`)) return
    act(u.id, () => api.post('/auth/reject-user', { user_id: u.id, reason: 'Rejected by admin' }), `${u.full_name} rejected.`)
  }

  const canManage = (u) => u.id !== me?.id && (isAdmin || RANK[u.role] < RANK[me?.role])
  const creatableRoles = ROLES.filter(r => isAdmin || RANK[r] < RANK[me?.role])

  const counts = {
    all: users.length,
    active: users.filter(u => u.account_status === 'active').length,
    pending: users.filter(u => ['pending_invite', 'pending_approval'].includes(u.account_status)).length,
    suspended: users.filter(u => ['suspended', 'suspicious', 'under_review'].includes(u.account_status)).length,
  }
  const visible = users
    .filter(u => filter === 'all'
      || (filter === 'active' && u.account_status === 'active')
      || (filter === 'pending' && ['pending_invite', 'pending_approval'].includes(u.account_status))
      || (filter === 'suspended' && ['suspended', 'suspicious', 'under_review'].includes(u.account_status)))
    .filter(u => !search.trim() || `${u.full_name} ${u.email} ${u.department || ''}`.toLowerCase().includes(search.toLowerCase()))

  const th = 'px-5 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider'
  const td = 'px-5 py-3 text-xs'

  return (
    <AppLayout title="User Management" subtitle="Accounts, roles and suspensions" onRefresh={() => { setLoading(true); load() }} loading={loading}>
      <div className="space-y-4">
        {msg && <Banner kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Banner>}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile label="Accounts" value={counts.all} loading={loading} icon={Users} />
          <StatTile label="Active" value={counts.active} loading={loading} color="#16a34a" bg="#f0fdf4" icon={ShieldCheck} />
          <StatTile label="Pending setup or approval" value={counts.pending} loading={loading} color="#b45309" bg="#fffbeb" icon={Clock} />
          <StatTile label="Suspended or under review" value={counts.suspended} loading={loading} color="#dc2626" bg="#fef2f2" icon={ShieldOff} />
        </div>

        {isItHead && suspensions.length > 0 && (
          <Card icon={AlertTriangle} iconColor="#dc2626" title={`Suspension Required (${suspensions.length})`} bodyClass="">
            <p className="text-xs px-5 pt-3" style={{ color: '#64748b' }}>These users have an unacknowledged HIGH or CRITICAL incident and will be suspended automatically when the timer runs out.</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead><tr style={{ borderBottom: '1px solid #f1f5f9', color: '#94a3b8' }}>{['User', 'Incident', 'Severity', 'Auto-suspends in', ''].map(h => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {suspensions.map(a => (
                    <tr key={a.incident_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td className={td}><p className="font-semibold" style={{ color: '#0f172a' }}>{a.full_name}</p><p style={{ color: '#94a3b8' }}>{a.email}</p></td>
                      <td className={`${td} font-mono`}>{a.case_number}</td>
                      <td className={td}><span className="font-bold" style={{ color: a.severity === 'CRITICAL' ? '#dc2626' : '#ea580c' }}>{a.severity}</span></td>
                      <td className={td}><Countdown key={`${a.incident_id}-${a.auto_suspend_in_minutes}`} minutesLeft={a.auto_suspend_in_minutes} /></td>
                      <td className={`${td} text-right`}>
                        <ActionBtn onClick={() => suspend({ ...a, id: a.user_id })} disabled={busyId === a.user_id} icon={ShieldOff} color="#dc2626" bg="#fef2f2" border="#fecaca">Suspend now</ActionBtn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {isAdmin && pending.length > 0 && (
          <Card icon={Clock} iconColor="#7c3aed" title={`Awaiting Approval (${pending.length})`} bodyClass="px-3 py-2">
            {pending.map(u => (
              <div key={u.id} className="flex items-center gap-3 px-2 py-2.5 flex-wrap" style={{ borderBottom: '1px solid #f1f5f9' }}>
                <div className="flex-1 min-w-[200px]">
                  <p className="text-xs font-semibold" style={{ color: '#0f172a' }}>{u.full_name}</p>
                  <p className="text-[11px]" style={{ color: '#94a3b8' }}>{u.email} · {getRoleLabel(u.role)}</p>
                </div>
                <ActionBtn onClick={() => act(u.id, () => api.post('/auth/approve-user', { user_id: u.id }), `${u.full_name} approved.`)} disabled={busyId === u.id} icon={CheckCircle} color="#16a34a" bg="#f0fdf4" border="#bbf7d0">Approve</ActionBtn>
                <ActionBtn onClick={() => reject(u)} disabled={busyId === u.id} icon={XCircle} color="#dc2626" bg="#fef2f2" border="#fecaca">Reject</ActionBtn>
              </div>
            ))}
          </Card>
        )}

        {isItHead && reactivations.length > 0 && (
          <Card icon={ShieldCheck} iconColor="#16a34a" title={`Awaiting Reactivation (${reactivations.length})`} bodyClass="px-3 py-2">
            {reactivations.map(u => (
              <div key={u.id} className="flex items-center gap-3 px-2 py-2.5 flex-wrap" style={{ borderBottom: '1px solid #f1f5f9' }}>
                <div className="flex-1 min-w-[200px]">
                  <p className="text-xs font-semibold" style={{ color: '#0f172a' }}>{u.full_name}</p>
                  <p className="text-[11px]" style={{ color: '#94a3b8' }}>{u.email} · {getRoleLabel(u.role)}</p>
                </div>
                <ActionBtn onClick={() => act(u.id, () => api.post('/auth/reactivate-user', { user_id: u.id }), `${u.full_name} reactivated.`)} disabled={busyId === u.id} icon={ShieldCheck} color="#16a34a" bg="#f0fdf4" border="#bbf7d0">Reactivate</ActionBtn>
              </div>
            ))}
          </Card>
        )}

        {showForm && (
          <Card icon={Plus} iconColor="#0ea5e9" title="Create Account"
            right={<button onClick={() => setShowForm(false)} className="p-1 rounded-md hover:bg-bg-800"><X size={14} style={{ color: '#94a3b8' }} /></button>}>
            <p className="text-xs mb-3" style={{ color: '#64748b' }}>The user receives a link to set their own password; an admin then approves the account.</p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div><label className="label">Full name</label><input className="input" value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} placeholder="Jane Smith" /></div>
              <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="jane@company.com" /></div>
              <div><label className="label">Role</label>
                <select className="input" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
                  {creatableRoles.map(r => <option key={r} value={r}>{getRoleLabel(r)}</option>)}
                </select>
              </div>
              <div><label className="label">Department</label>
                <select className="input" value={form.department_id}
                  onChange={e => e.target.value === '__new__' ? addDepartment() : setForm(f => ({ ...f, department_id: e.target.value }))}>
                  <option value="">Unassigned</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  <option value="__new__">+ Add new department…</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={create} disabled={saving} className="btn-primary gap-1.5 text-xs"><Send size={13} />{saving ? 'Creating…' : 'Create and send link'}</button>
              <button onClick={() => setShowForm(false)} className="btn-secondary text-xs">Cancel</button>
            </div>
          </Card>
        )}

        <Card icon={Users} title="All Accounts" bodyClass=""
          right={<>
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: '#94a3b8' }} />
              <input className="input pl-7 text-xs py-1.5 w-48" placeholder="Search name, email, department…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Segmented options={[['all', `All ${counts.all}`], ['active', 'Active'], ['pending', 'Pending'], ['suspended', 'Suspended']]} value={filter} onChange={setFilter} />
            {isItHead && !showForm && <button onClick={() => setShowForm(true)} className="btn-primary gap-1.5 text-xs py-1.5"><Plus size={13} />New account</button>}
          </>}>
          {loading ? (
            <div className="p-5 space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-10 shimmer rounded-xl" />)}</div>
          ) : visible.length === 0 ? (
            <Empty icon={Users} title="No accounts match" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead><tr style={{ background: '#fafafa', borderBottom: '1px solid #f1f5f9', color: '#94a3b8' }}>{['Name', 'Role', 'Department', 'Status', 'Created', ''].map(h => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {visible.map(u => {
                    const suspended = ['suspended', 'suspicious', 'under_review'].includes(u.account_status)
                    return (
                      <tr key={u.id} className="hover:bg-bg-800" style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td className={td}>
                          <p className="font-semibold" style={{ color: '#0f172a' }}>{u.full_name}{u.id === me?.id && <span className="ml-1.5 text-[10px]" style={{ color: '#94a3b8' }}>(you)</span>}</p>
                          <p className="font-mono text-[11px]" style={{ color: '#94a3b8' }}>{u.email}</p>
                        </td>
                        <td className={td} style={{ color: '#475569' }}>{getRoleLabel(u.role)}</td>
                        <td className={td} style={{ color: '#64748b' }}>{u.department || '-'}</td>
                        <td className={td}><Pill status={u.account_status} /></td>
                        <td className={td} style={{ color: '#94a3b8' }}>{formatDate(u.created_at)}</td>
                        <td className={`${td} text-right`}>
                          <div className="flex gap-1.5 justify-end">
                            {u.account_status === 'pending_invite' && isItHead && (
                              <ActionBtn onClick={() => act(u.id, () => api.post('/auth/resend-invite', { user_id: u.id }), `Setup link resent to ${u.email}.`)} disabled={busyId === u.id} icon={Send} color="#475569" bg="#f8fafc" border="#e2e8f0">Resend link</ActionBtn>
                            )}
                            {canManage(u) && u.account_status === 'active' && (
                              <ActionBtn onClick={() => suspend(u)} disabled={busyId === u.id} icon={ShieldOff} color="#dc2626" bg="#fef2f2" border="#fecaca">Suspend</ActionBtn>
                            )}
                            {canManage(u) && suspended && (
                              <ActionBtn onClick={() => reinstate(u)} disabled={busyId === u.id} icon={ShieldCheck} color="#16a34a" bg="#f0fdf4" border="#bbf7d0">Reinstate</ActionBtn>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
