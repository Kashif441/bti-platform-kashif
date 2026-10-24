import { useState, useEffect } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { getUser, clearAuth, hasRole, getRoleLabel } from '../../utils/auth'
import api from '../../api/client'
import {
  LayoutDashboard, ShieldAlert, Siren, Users, Map,
  HardDrive, FileText, Search, Database, Settings,
  LogOut, Shield, X, Plug, BarChart2, Monitor, ScanLine,
} from 'lucide-react'

const NAV_ITEMS = [
  { to: '/dashboard',     icon: LayoutDashboard, label: 'Dashboard',  roles: ['admin','it_head','manager','team_lead','analyst'] },
  { to: '/alerts',        icon: Siren,           label: 'Alerts',     roles: ['admin','it_head','manager','team_lead','analyst'], badge: true },
  { to: '/incidents',     icon: ShieldAlert,     label: 'Incidents',  roles: ['admin','it_head','manager','team_lead','analyst'] },
  { to: '/users',         icon: Users,           label: 'Profiles',   roles: ['admin','it_head','manager','team_lead','analyst'] },
  { to: '/heatmap',       icon: Map,             label: 'Heatmap',    roles: ['admin','it_head','manager','team_lead'] },
  { to: '/hunt',          icon: Search,          label: 'Hunt',       roles: ['admin','analyst','team_lead'] },
  { to: '/assets',        icon: HardDrive,       label: 'Assets',     roles: ['admin','it_head','manager'] },
  { to: '/connectors',    icon: Plug,            label: 'Connectors', roles: ['admin','it_head','manager'] },
  { to: '/audit',         icon: FileText,        label: 'Audit',      roles: ['admin','it_head','manager'] },
  { to: '/reports',       icon: BarChart2,       label: 'Reports',    roles: ['admin','it_head','manager'] },
  { to: '/storage',       icon: Database,        label: 'Storage',    roles: ['admin','it_head','manager','team_lead','employee'] },
  { to: '/agent-download',icon: Monitor,         label: 'Agent',      roles: ['admin','it_head','manager','team_lead','analyst','employee'] },
  { to: '/file-scans',    icon: ScanLine,        label: 'Scans',      roles: ['admin','it_head','manager','team_lead','analyst','employee'] },
  { to: '/manage/users',  icon: Users,           label: 'Users',      roles: ['admin','it_head'] },
  { to: '/settings',      icon: Settings,        label: 'Settings',   roles: ['admin','it_head'] },
]

function NavItem({ to, icon: Icon, label, badge, alertCount, onClose }) {
  return (
    <NavLink
      to={to}
      onClick={onClose}
      title={label}
      className="group flex flex-col items-center gap-1.5 py-1.5 px-2 w-full text-center transition-all duration-150"
    >
      {({ isActive }) => (
        <>
          <div
            className="relative w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200"
            style={
              isActive
                ? {
                    background: '#ffffff',
                    boxShadow: '0 6px 20px rgba(15,23,42,0.22), 0 2px 8px rgba(15,23,42,0.14)',
                    color: '#0f172a',
                  }
                : {
                    background: 'transparent',
                    color: '#94a3b8',
                  }
            }
          >
            <Icon size={19} />
            {badge && alertCount > 0 && (
              <span
                className="absolute -top-1 -right-1 min-w-[17px] h-[17px] rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center px-1"
              >
                {alertCount > 99 ? '99+' : alertCount}
              </span>
            )}
          </div>
          <span
            className="text-[9px] font-semibold leading-none tracking-wide transition-colors"
            style={{ color: isActive ? '#0f172a' : '#94a3b8' }}
          >
            {label}
          </span>
        </>
      )}
    </NavLink>
  )
}

export default function Sidebar({ isOpen, onClose }) {
  const [alertCount, setAlertCount] = useState(0)
  const navigate = useNavigate()
  const user = getUser()

  useEffect(() => {
    const fetchAlerts = () =>
      api.get('/alerts').then(r => setAlertCount((r.data || []).length)).catch(() => {})
    fetchAlerts()
    const t = setInterval(fetchAlerts, 15000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (isOpen) document.body.classList.add('overflow-locked')
    else        document.body.classList.remove('overflow-locked')
    return ()   => document.body.classList.remove('overflow-locked')
  }, [isOpen])

  const handleLogout = () => {
    api.post('/auth/logout').catch(() => {}).finally(() => {
      clearAuth()
      navigate('/login')
    })
  }

  const displayName = user?.full_name || user?.email?.split('@')[0] || user?.username?.split('@')[0] || 'User'
  const initials    = displayName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'U'
  const visibleItems = NAV_ITEMS.filter(i => !i.roles || hasRole(i.roles))

  const sidebarContent = (
    <aside
      className="flex flex-col h-full"
      style={{
        width: 80,
        background: '#f1f5f9',
        borderRight: '1px solid #e2e8f0',
        boxShadow: '2px 0 12px rgba(15,23,42,0.05)',
      }}
    >
      {/* Brand */}
      <div
        className="flex items-center justify-center py-4 shrink-0"
        style={{ borderBottom: '1px solid #e2e8f0' }}
      >
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center"
          style={{
            background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
            boxShadow: '0 4px 12px rgba(15,23,42,0.25)',
          }}
        >
          <Shield size={18} className="text-white" />
        </div>
        <button
          onClick={onClose}
          className="lg:hidden absolute right-2 top-3 p-1 rounded text-slate-400 hover:text-slate-700"
        >
          <X size={16} />
        </button>
      </div>

      {/* Nav items */}
      <nav className="flex-1 overflow-y-auto py-2 space-y-0.5">
        {visibleItems.map(item => (
          <NavItem key={item.to} {...item} alertCount={alertCount} onClose={onClose} />
        ))}
      </nav>

      {/* Footer */}
      <div className="shrink-0 pb-3" style={{ borderTop: '1px solid #e2e8f0' }}>
        {/* Live dot */}
        <div className="flex flex-col items-center pt-2 pb-1">
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse-dot" />
            <span className="text-[8px] text-green-500 font-semibold">LIVE</span>
          </div>
        </div>

        {/* User avatar + logout */}
        <button
          title={`${displayName} (${getRoleLabel(user?.role)}) — click to sign out`}
          onClick={handleLogout}
          className="group flex flex-col items-center gap-1 w-full py-1.5 px-2 transition-all rounded-xl hover:bg-red-50 mx-0"
        >
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-bold text-white transition-all"
            style={{
              background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
              boxShadow: '0 2px 8px rgba(15,23,42,0.20)',
            }}
          >
            {initials}
          </div>
          <LogOut size={10} className="text-slate-300 group-hover:text-red-400 transition-colors" />
        </button>
      </div>
    </aside>
  )

  return (
    <>
      {/* Desktop fixed */}
      <div className="hidden lg:flex fixed left-0 top-0 h-screen z-40">
        {sidebarContent}
      </div>

      {/* Mobile drawer */}
      <div
        className={`lg:hidden fixed inset-0 z-50 flex transition-opacity duration-200 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className={`flex transition-transform duration-200 ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          {sidebarContent}
        </div>
        <div className="flex-1 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      </div>
    </>
  )
}
