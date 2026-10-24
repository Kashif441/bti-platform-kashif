import { useState } from 'react'
import Sidebar from './Sidebar'
import TopNav from './TopNav'

export default function AppLayout({ children, title, subtitle, onRefresh, loading, fullHeight }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f8fafc' }}>
      {/* Center the entire app shell on ultra-wide screens */}
      <div className="max-w-[1920px] mx-auto relative min-h-screen">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <div className="lg:ml-[80px] flex flex-col min-h-screen min-w-0 overflow-x-hidden">
          <TopNav
            title={title}
            subtitle={subtitle}
            onRefresh={onRefresh}
            loading={loading}
            onMenuOpen={() => setSidebarOpen(true)}
          />
          <main className={
            fullHeight
              ? 'flex-1 flex flex-col overflow-hidden p-3 sm:p-4 min-w-0'
              : 'flex-1 px-4 sm:px-6 lg:px-8 py-4 sm:py-6 overflow-x-hidden min-w-0'
          }>
            {children}
          </main>
        </div>
      </div>
    </div>
  )
}
