import { useState } from 'react'
import Sidebar from './Sidebar'
import TopNav from './TopNav'

export default function AppLayout({ children, title, subtitle, onRefresh, loading, fullHeight }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="min-h-screen bg-bg-900">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="lg:ml-64 flex flex-col min-h-screen">
        <TopNav
          title={title}
          subtitle={subtitle}
          onRefresh={onRefresh}
          loading={loading}
          onMenuOpen={() => setSidebarOpen(true)}
        />
        <main className={fullHeight ? 'flex-1 flex flex-col overflow-hidden p-3 sm:p-4' : 'flex-1 p-4 sm:p-6'}>
          {children}
        </main>
      </div>
    </div>
  )
}
