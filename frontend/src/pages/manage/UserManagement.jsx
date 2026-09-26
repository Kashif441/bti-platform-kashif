import { useState, useEffect } from 'react'
import { Plus, ShieldOff, ShieldCheck } from 'lucide-react'
import AppLayout from '../../components/layout/AppLayout'
import PageHeader from '../../components/ui/PageHeader'
import { Table, Th, Td, Tr } from '../../components/ui/Table'
import { StatusBadge } from '../../components/ui/Badge'
import EmptyState from '../../components/ui/EmptyState'
import { getRoleLabel, getRoleColor } from '../../utils/auth'
import api from '../../api/client'
import { formatDate } from '../../utils/format'

const ROLES = ['employee','analyst','team_lead','manager','hod','admin']

export default function UserManagement() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ full_name:'', email:'', password:'', role:'analyst' })
  const [saving, setSaving] = useState(false)

  const fetchUsers = () => {
    api.get('/users')
      .then(r => setUsers(r.data || []))
      .catch(() => setUsers([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    let cancelled = false
    api.get('/users')
      .then(r => { if (!cancelled) { setUsers(r.data || []); setLoading(false) } })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const create = () => {
    setSaving(true)
    api.post('/users', form)
      .then(() => {
        setShowForm(false)
        setForm({ full_name:'', email:'', password:'', role:'analyst' })
        fetchUsers()
      })
      .catch(() => fetchUsers())
      .finally(() => setSaving(false))
  }

  const toggleSuspend = (user) => {
    const req = user.is_suspended
      ? api.put(`/users/${user.id}/reinstate`, { reason: 'Admin action' })
      : api.put(`/users/${user.id}/suspend`, { reason: 'Admin action' })
    req.then(() => fetchUsers()).catch(() => fetchUsers())
  }

  return (
    <AppLayout title="User Management" subtitle="Manage SOC team accounts and roles">
      <PageHeader title="User Management"
        subtitle={`${users.length} users registered`}
        actions={<button onClick={() => setShowForm(v => !v)} className="btn-primary gap-2"><Plus size={14}/>Add User</button>}
      />
      {showForm && (
        <div className="card p-5 mb-4 animate-slide-in">
          <h3 className="text-sm font-semibold text-text-primary mb-4">Create New User</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><label className="label">Full Name</label><input className="input" value={form.full_name} onChange={e=>setForm(f=>({...f,full_name:e.target.value}))} placeholder="John Doe" /></div>
            <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={e=>setForm(f=>({...f,email:e.target.value}))} placeholder="john@bti.local" /></div>
            <div><label className="label">Password</label><input className="input" type="password" value={form.password} onChange={e=>setForm(f=>({...f,password:e.target.value}))} placeholder="••••••••" /></div>
            <div><label className="label">Role</label>
              <select className="input" value={form.role} onChange={e=>setForm(f=>({...f,role:e.target.value}))}>
                {ROLES.map(r => <option key={r} value={r}>{getRoleLabel(r)}</option>)}
              </select>
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={create} disabled={saving} className="btn-primary">{saving ? 'Creating...' : 'Create User'}</button>
            <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}
      <div className="card">
        {loading ? <div className="p-6 space-y-2">{Array.from({length:5}).map((_,i)=><div key={i} className="h-10 shimmer rounded"/>)}</div>
        : users.length === 0 ? <EmptyState icon="👥" title="No users" message="Create the first user account." />
        : (
          <Table minWidth="650px">
            <thead><tr className="border-b border-border">
              <Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Created</Th><Th>Actions</Th>
            </tr></thead>
            <tbody>
              {users.map(u => (
                <Tr key={u.id}>
                  <Td><span className="font-medium">{u.full_name}</span></Td>
                  <Td><span className="font-mono text-xs text-text-secondary">{u.email}</span></Td>
                  <Td><span className={getRoleColor(u.role)}>{getRoleLabel(u.role)}</span></Td>
                  <Td><StatusBadge status={u.is_suspended ? 'inactive' : 'active'} /></Td>
                  <Td><span className="text-text-muted text-xs">{formatDate(u.created_at)}</span></Td>
                  <Td>
                    <button onClick={() => toggleSuspend(u)} className={`btn-ghost p-1.5 gap-1 text-xs ${u.is_suspended ? 'text-risk-low' : 'text-risk-critical'}`}>
                      {u.is_suspended ? <><ShieldCheck size={13}/> Reinstate</> : <><ShieldOff size={13}/> Suspend</>}
                    </button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </AppLayout>
  )
}
