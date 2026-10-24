import { RefreshCw, Menu, Shield } from 'lucide-react'

export default function TopNav({ title, subtitle, onRefresh, loading, onMenuOpen }) {
  return (
    <header
      className="sticky top-0 z-30 flex items-center justify-between h-14 px-4 sm:px-6"
      style={{
        background: 'rgba(255,255,255,0.75)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderBottom: '1px solid rgba(212,214,232,0.6)',
        boxShadow: '0 1px 0 rgba(100,100,160,0.06)',
      }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onMenuOpen}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
        >
          <Menu size={18} />
        </button>

        <div
          className="hidden lg:flex items-center justify-center w-6 h-6 rounded-md shrink-0"
          style={{ background: 'linear-gradient(135deg, #0f172a, #0f172a)' }}
        >
          <Shield size={12} className="text-white" />
        </div>

        <div className="min-w-0">
          <h1 className="text-[13px] font-semibold text-text-primary leading-none truncate">{title}</h1>
          {subtitle && (
            <p className="text-[11px] text-text-muted mt-0.5 hidden sm:block truncate">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {/* Live indicator */}
        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full"
          style={{ background: 'rgba(22,163,74,0.08)', border: '1px solid rgba(22,163,74,0.18)' }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse-dot" />
          <span className="text-[11px] text-green-700 font-medium">Live</span>
        </div>

        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={loading}
            title="Refresh data"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-text-muted hover:text-text-primary transition-all text-xs font-medium disabled:opacity-40"
            style={{ background: 'rgba(255,255,255,0.8)', border: '1px solid #d4d6e8' }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        )}
      </div>
    </header>
  )
}
