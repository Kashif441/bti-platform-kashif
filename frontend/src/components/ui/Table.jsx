export function Table({ children, minWidth }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" style={minWidth ? { minWidth } : undefined}>{children}</table>
    </div>
  )
}
export function Th({ children, className = '' }) {
  return (
    <th className={`px-2 sm:px-4 py-2 sm:py-3 text-left text-xs font-semibold text-text-muted uppercase tracking-wider border-b border-border ${className}`}>
      {children}
    </th>
  )
}
export function Td({ children, className = '' }) {
  return <td className={`px-2 sm:px-4 py-2 sm:py-3 text-text-primary ${className}`}>{children}</td>
}
export function Tr({ children, onClick, className = '' }) {
  return (
    <tr
      onClick={onClick}
      className={`table-row ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </tr>
  )
}
