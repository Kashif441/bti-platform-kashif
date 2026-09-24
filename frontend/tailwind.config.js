/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: {
          950: '#f0f0f0',
          900: '#fafafa',
          800: '#f5f5f5',
          700: '#eeeeee',
          600: '#e5e5e5',
          500: '#d4d4d4',
        },
        border: {
          DEFAULT: '#ebebeb',
          light: '#f3f3f3',
          strong: '#d4d4d4',
        },
        text: {
          primary: '#111111',
          secondary: '#555555',
          muted: '#888888',
          inverse: '#ffffff',
        },
        accent: {
          blue: '#4f46e5',
          'blue-hover': '#4338ca',
          cyan: '#0891b2',
        },
        risk: {
          critical: '#dc2626',
          'critical-bg': '#fef2f2',
          'critical-border': '#fecaca',
          high: '#ea580c',
          'high-bg': '#fff7ed',
          'high-border': '#fed7aa',
          medium: '#ca8a04',
          'medium-bg': '#fefce8',
          'medium-border': '#fde047',
          low: '#16a34a',
          'low-bg': '#f0fdf4',
          'low-border': '#bbf7d0',
        },
        white: '#ffffff',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'], mono: ['JetBrains Mono', 'monospace'] },
      animation: { 'fade-in': 'fadeIn 0.2s ease-out', 'slide-in': 'slideIn 0.25s ease-out', shimmer: 'shimmer 1.5s infinite' },
      keyframes: {
        fadeIn: { from: { opacity: 0 }, to: { opacity: 1 } },
        slideIn: { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'translateY(0)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
      },
    },
  },
  plugins: [],
}
