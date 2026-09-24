import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import PrivateRoute from './components/auth/PrivateRoute'

import Login          from './pages/Login'
import Dashboard      from './pages/Dashboard'
import Alerts         from './pages/Alerts'
import Incidents      from './pages/Incidents'
import IncidentDetail from './pages/IncidentDetail'
import UserProfile    from './pages/UserProfile'
import Heatmap        from './pages/Heatmap'
import Assets         from './pages/Assets'
import Audit          from './pages/Audit'
import Storage        from './pages/Storage'
import Hunt           from './pages/Hunt'
import Settings       from './pages/Settings'
import UserManagement from './pages/manage/UserManagement'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        <Route path="/dashboard"  element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        <Route path="/alerts"     element={<PrivateRoute><Alerts /></PrivateRoute>} />
        <Route path="/incidents"  element={<PrivateRoute><Incidents /></PrivateRoute>} />
        <Route path="/incidents/:incidentId" element={<PrivateRoute><IncidentDetail /></PrivateRoute>} />
        <Route path="/users"      element={<PrivateRoute><UserProfile /></PrivateRoute>} />
        <Route path="/users/:userId" element={<PrivateRoute><UserProfile /></PrivateRoute>} />
        <Route path="/heatmap"    element={<PrivateRoute roles={['admin','hod','manager','team_lead']}><Heatmap /></PrivateRoute>} />
        <Route path="/assets"     element={<PrivateRoute roles={['admin','hod','manager']}><Assets /></PrivateRoute>} />
        <Route path="/hunt"       element={<PrivateRoute roles={['admin','analyst','team_lead']}><Hunt /></PrivateRoute>} />
        <Route path="/audit"      element={<PrivateRoute roles={['admin','hod','manager']}><Audit /></PrivateRoute>} />
        <Route path="/storage"    element={<PrivateRoute roles={['admin','hod','manager','team_lead']}><Storage /></PrivateRoute>} />
        <Route path="/settings"   element={<PrivateRoute roles={['admin','hod']}><Settings /></PrivateRoute>} />
        <Route path="/manage/users" element={<PrivateRoute roles={['admin']}><UserManagement /></PrivateRoute>} />

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
