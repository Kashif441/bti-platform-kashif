export default function PageBanner({ icon: Icon, title, subtitle, color = '#0f172a', actions, tag, children }) {
  return (
    <div
      className="relative rounded-2xl mb-6 overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${color}10 0%, ${color}05 60%, transparent 100%)`,
        border: `1px solid ${color}22`,
      }}
    >
      {/* Left accent stripe */}
      <div className="absolute left-0 top-0 bottom-0 w-1 rounded-r-full" style={{ background: `linear-gradient(180deg, ${color}, ${color}88)` }} />

      <div className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3 pl-6">
        <div className="flex items-center gap-3.5 flex-1 min-w-0">
          {Icon && (
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: `${color}15`, border: `1.5px solid ${color}28` }}
            >
              <Icon size={18} style={{ color }} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[17px] font-bold text-text-primary leading-none">{title}</h1>
              {tag && (
                <span
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{ background: `${color}15`, color, border: `1px solid ${color}25` }}
                >{tag}</span>
              )}
            </div>
            {subtitle && <p className="text-[12px] text-text-muted mt-1 leading-none">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
      </div>
      {children}
    </div>
  )
}
