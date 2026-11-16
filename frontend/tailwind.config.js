/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        /* Content area — lavender SaaS palette */
        bg: {
          primary: '#f8fafc', /* alias for the main page background */
          950: '#f1f5f9',
          900: '#f8fafc',   /* main background — light gray */
          800: '#f1f5f9',
          700: '#e2e8f0',
          600: '#cbd5e1',
          500: '#94a3b8',
        },
        border: {
          DEFAULT: '#e2e8f0',
          light:   '#f1f5f9',
          strong:  '#cbd5e1',
        },
        text: {
          primary:   '#0f172a',
          secondary: '#475569',
          muted:     '#94a3b8',
          inverse:   '#ffffff',
        },
        accent: {
          blue:        '#0f172a',
          'blue-hover':'#1e293b',
          cyan:        '#0891b2',
        },
        /* Icon-only sidebar — white panel */
        sidebar: {
          bg:           '#ffffff',
          surface:      '#f8fafc',
          border:       '#e2e8f0',
          hover:        '#f0f0fc',
          active:       'rgba(79,70,229,0.10)',
          text:         '#94a3b8',
          'text-hover': '#1e293b',
          'text-active':'#4f46e5',
          muted:        '#b0b4cc',
        },
        risk: {
          critical:        '#dc2626',
          'critical-bg':   '#fef2f2',
          'critical-border':'#fecaca',
          high:            '#ea580c',
          'high-bg':       '#fff7ed',
          'high-border':   '#fed7aa',
          medium:          '#ca8a04',
          'medium-bg':     '#fefce8',
          'medium-border': '#fde047',
          low:             '#16a34a',
          'low-bg':        '#f0fdf4',
          'low-border':    '#bbf7d0',
        },
        white: '#ffffff',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      boxShadow: {
        card:    '0 1px 3px rgba(15,23,42,0.06), 0 1px 2px rgba(15,23,42,0.04)',
        'card-md':'0 4px 16px rgba(15,23,42,0.08), 0 2px 6px rgba(15,23,42,0.05)',
        'card-lg':'0 10px 32px rgba(15,23,42,0.12), 0 4px 10px rgba(15,23,42,0.07)',
        sidebar: '2px 0 12px rgba(15,23,42,0.06)',
      },
      animation: {
        'fade-in':  'fadeIn 0.2s ease-out',
        'slide-in': 'slideIn 0.25s ease-out',
        shimmer:    'shimmer 1.5s infinite',
        'pulse-dot':'pulseDot 2s ease-in-out infinite',
        'float':    'float 4s ease-in-out infinite',
        'spin-slow':'spinSlow 18s linear infinite',
        'pulse-ring':'ringExpand 3s ease-out infinite',
        'pulse-ring-2':'ringExpand 3s ease-out infinite 1.5s',
      },
      keyframes: {
        fadeIn:   { from: { opacity: 0 },                               to: { opacity: 1 } },
        slideIn:  { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'translateY(0)' } },
        shimmer:  { '0%': { backgroundPosition: '-200% 0' },            '100%': { backgroundPosition: '200% 0' } },
        pulseDot: { '0%,100%': { opacity: 1, transform: 'scale(1)' },   '50%': { opacity: 0.5, transform: 'scale(0.85)' } },
        float:    { '0%,100%': { transform: 'translateY(0px)' },        '50%': { transform: 'translateY(-14px)' } },
        spinSlow: { from: { transform: 'translate(-50%,-50%) rotate(0deg)' }, to: { transform: 'translate(-50%,-50%) rotate(360deg)' } },
        ringExpand: {
          '0%':   { transform: 'translate(-50%,-50%) scale(0.85)', opacity: '0.5' },
          '100%': { transform: 'translate(-50%,-50%) scale(1.4)',  opacity: '0' },
        },
      },
    },
  },
  plugins: [],
}
