import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { getUser, clearAuth, hasRole, getRoleLabel } from '../../utils/auth'
import api from '../../api/client'
import { useEffect } from 'react'
import {
  LayoutDashboard, ShieldAlert, Siren, Users, Map,
  HardDrive, FileText, Search, Database, Settings,
  LogOut, Shield, X, Plug, BarChart2
} from 'lucide-react'

const NAV_ITEMS = [
  { to: '/dashboard',  icon: LayoutDashboard, label: 'Dashboard',      roles: ['admin','it_head','manager','team_lead','analyst'] },
  { to: '/alerts',     icon: Siren,           label: 'Alerts',         roles: ['admin','it_head','manager','team_lead','analyst'], badge: true },
  { to: '/incidents',  icon: ShieldAlert,     label: 'Incidents',      roles: ['admin','it_head','manager','team_lead','analyst'] },
  { to: '/users',      icon: Users,           label: 'User Profiles',  roles: ['admin','it_head','manager','team_lead','analyst'] },
  { to: '/heatmap',    icon: Map,             label: 'Risk Heatmap',   roles: ['admin','it_head','manager','team_lead'] },
  { to: '/assets',     icon: HardDrive,       label: 'Asset Registry', roles: ['admin','it_head','manager'] },
  { to: '/hunt',       icon: Search,          label: 'Threat Hunt',    roles: ['admin','analyst','team_lead'] },
  { to: '/connectors', icon: Plug,            label: 'Connectors',     roles: ['admin','it_head','manager'] },
  { to: '/audit',      icon: FileText,        label: 'Audit Trail',    roles: ['admin','it_head','manager'] },
  { to: '/reports',    icon: BarChart2,       label: 'Reports',        roles: ['admin','it_head','manager'] },
  { to: '/storage',    icon: Database,        label: 'Storage Vault',  roles: ['admin','it_head','manager','team_lead','employee'] },
]
const ADMIN_ITEMS = [
  { to: '/manage/users', icon: Users,     label: 'User Management', roles: ['admin','it_head'] },
  { to: '/settings',     icon: Settings,  label: 'Settings',        roles: ['admin','it_head'] },
]

export default function Sidebar({ isOpen, onClose }) {
  const [alertCount, setAlertCount] = useState(0)
  const navigate = useNavigate()
  const user = getUser()

  useEffect(() => {
    const fetch = () => api.get('/alerts').then(r => setAlertCount((r.data||[]).length)).catch(()=>{})
    fetch()
    const t = setInterval(fetch, 15000)
    return () => clearInterval(t)
  }, [])

  const handleLogout = () => {
    api.post('/auth/logout').catch(() => {}).finally(() => {
      clearAuth()
      navigate('/login')
    })
  }
  const visibleNav = NAV_ITEMS.filter(i => !i.roles || hasRole(i.roles))
  const visibleAdmin = ADMIN_ITEMS.filter(i => hasRole(i.roles))

  const displayName = user?.full_name || user?.email?.split('@')[0] || user?.username?.split('@')[0] || 'User'
  const initials = displayName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'U'

  const sidebarContent = (
    <aside className="flex flex-col h-full w-64 bg-white border-r border-border">
      {/* Logo */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}>
            <Shield size={16} className="text-white" />
          </div>
          <div>
            <p className="text-sm font-bold text-text-primary tracking-wide">BTI Platform</p>
            <p className="text-[10px] text-text-muted">Threat Intelligence</p>
          </div>
        </div>
        <button onClick={onClose} className="lg:hidden p-1 text-text-muted hover:text-text-primary transition-colors">
          <X size={16} />
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        <div className="pb-1 px-2">
          <p className="text-[10px] font-semibold text-text-muted uppercase tracking-widest">Navigation</p>
        </div>
        {visibleNav.map(({ to, icon: Icon, label, badge }) => (
          <NavLink key={to} to={to} onClick={onClose}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all duration-150
              ${isActive
                ? 'bg-[#eef2ff] text-[#4f46e5] font-semibold'
                : 'text-text-secondary hover:bg-bg-800 hover:text-text-primary'}`
            }
          >
            <Icon size={16} className="shrink-0" />
            <span className="flex-1">{label}</span>
            {badge && alertCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#fee2e2] text-[#dc2626] text-[10px] font-bold min-w-[18px] text-center">
                {alertCount > 99 ? '99+' : alertCount}
              </span>
            )}
          </NavLink>
        ))}

        {visibleAdmin.length > 0 && (
          <>
            <div className="pt-4 pb-1 px-2">
              <p className="text-[10px] font-semibold text-text-muted uppercase tracking-widest">Administration</p>
            </div>
            {visibleAdmin.map(({ to, icon: Icon, label }) => (
              <NavLink key={to} to={to} onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all duration-150
                  ${isActive
                    ? 'bg-[#eef2ff] text-[#4f46e5] font-semibold'
                    : 'text-text-secondary hover:bg-bg-800 hover:text-text-primary'}`
                }
              >
                <Icon size={16} className="shrink-0" />
                <span className="flex-1">{label}</span>
              </NavLink>
            ))}
          </>
        )}
      </nav>

      {/* Footer: user + logout */}
      <div className="p-3 border-t border-border space-y-1">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
            style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}>
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-text-primary truncate">{displayName}</p>
            <p className="text-[10px] text-text-muted">{getRoleLabel(user?.role)}</p>
          </div>
        </div>
        <button onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-text-muted hover:text-risk-critical hover:bg-risk-critical-bg transition-all duration-150">
          <LogOut size={16} />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  )

  return (
    <>
      {/* Desktop */}
      <div className="hidden lg:flex fixed left-0 top-0 h-screen z-40">
        {sidebarContent}
      </div>

      {/* Mobile overlay */}
      {isOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="flex">{sidebarContent}</div>
          <div className="flex-1 bg-black/30" onClick={onClose} />
        </div>
      )}
    </>
  )
}
