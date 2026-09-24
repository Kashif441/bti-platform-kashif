export default function RiskGauge({ score = 0, band = 'LOW' }) {
  const COLORS = { CRITICAL: '#dc2626', HIGH: '#ea580c', MEDIUM: '#ca8a04', LOW: '#16a34a' }
  const color = COLORS[band?.toUpperCase()] || '#22c55e'
  const r = 54, cx = 64, cy = 64
  const circ = Math.PI * r  // half circle
  const pct = Math.min(Math.max(score, 0), 100) / 100
  const dash = pct * circ
  return (
    <div className="flex flex-col items-center">
      <svg width="128" height="80" viewBox="0 0 128 80">
        {/* Track */}
        <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none" stroke="#ebebeb" strokeWidth="10" strokeLinecap="round" />
        {/* Fill */}
        <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`} />
        {/* Needle circle */}
        <circle cx={cx} cy={cy} r="6" fill="white" stroke="#ebebeb" strokeWidth="2" />
        {/* Score */}
        <text x={cx} y={cy - 6} textAnchor="middle" fill="#111111" fontSize="22" fontWeight="700" fontFamily="Inter">{score}</text>
        <text x={cx} y={cy + 10} textAnchor="middle" fill="#888888" fontSize="10" fontFamily="Inter">/ 100</text>
      </svg>
      <span className="text-sm font-bold mt-1" style={{ color }}>{band}</span>
    </div>
  )
}
