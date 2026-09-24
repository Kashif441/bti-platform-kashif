import { RefreshCw, Menu, Bell, Plus } from 'lucide-react'

export default function TopNav({ title, subtitle, onRefresh, loading, onMenuOpen, alertCount = 0 }) {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between h-14 px-4 sm:px-6 bg-white border-b border-border">
      <div className="flex items-center gap-3">
        <button onClick={onMenuOpen} className="lg:hidden p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-800 transition-colors">
          <Menu size={18} />
        </button>
        <div>
          <h1 className="text-sm font-semibold text-text-primary leading-none">{title}</h1>
          {subtitle && <p className="text-xs text-text-muted mt-0.5 hidden sm:block">{subtitle}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {onRefresh && (
          <button onClick={onRefresh} disabled={loading}
            className="p-1.5 rounded-lg border border-border text-text-muted hover:text-text-primary hover:bg-bg-800 transition-colors disabled:opacity-40">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        )}
        <div className="relative">
          <button className="p-1.5 rounded-lg border border-border text-text-muted hover:text-text-primary hover:bg-bg-800 transition-colors">
            <Bell size={15} />
          </button>
          {alertCount > 0 && (
            <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-risk-critical rounded-full text-[9px] text-white flex items-center justify-center font-bold">
              {alertCount > 9 ? '9+' : alertCount}
            </span>
          )}
        </div>
        <button className="btn-primary gap-1.5 px-3 py-1.5 text-xs">
          <Plus size={13} />
          New Incident
        </button>
      </div>
    </header>
  )
}
