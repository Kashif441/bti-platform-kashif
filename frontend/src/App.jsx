import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import PrivateRoute from './components/auth/PrivateRoute'
import { getUser } from './utils/auth'

function DefaultRedirect() {
  const user = getUser()
  if (!user) return <Landing />
  return <Navigate to={user.role === 'employee' ? '/storage' : '/dashboard'} replace />
}

import Landing              from './pages/Landing'
import Login                from './pages/Login'
import SetPassword          from './pages/SetPassword'
import SecurityChallenge    from './pages/SecurityChallenge'
import TotpSetup            from './pages/TotpSetup'
import ResetTotp            from './pages/ResetTotp'
import SetSecurityQuestions from './pages/SetSecurityQuestions'
import Dashboard        from './pages/Dashboard'
import Alerts           from './pages/Alerts'
import Incidents        from './pages/Incidents'
import IncidentDetail   from './pages/IncidentDetail'
import UserProfile      from './pages/UserProfile'
import Heatmap          from './pages/Heatmap'
import Assets           from './pages/Assets'
import Audit            from './pages/Audit'
import Storage          from './pages/Storage'
import Hunt             from './pages/Hunt'
import Connectors       from './pages/Connectors'
import Settings         from './pages/Settings'
import UserManagement   from './pages/manage/UserManagement'
import Reports          from './pages/Reports'
import AgentDownload    from './pages/AgentDownload'
import FileScanHistory  from './pages/FileScanHistory'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public routes — no auth required */}
        <Route path="/login"              element={<Login />} />
        <Route path="/set-password"       element={<SetPassword />} />
        <Route path="/security-challenge" element={<SecurityChallenge />} />
        <Route path="/reset-totp"         element={<ResetTotp />} />
        <Route path="/"                   element={<DefaultRedirect />} />

        {/* First-login onboarding — authenticated, all roles */}
        <Route path="/setup-totp"              element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst','employee']}><TotpSetup /></PrivateRoute>} />
        <Route path="/setup-security-questions" element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst','employee']}><SetSecurityQuestions /></PrivateRoute>} />

        {/* Protected routes */}
        <Route path="/dashboard"  element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst']}><Dashboard /></PrivateRoute>} />
        <Route path="/alerts"     element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst']}><Alerts /></PrivateRoute>} />
        <Route path="/incidents"  element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst']}><Incidents /></PrivateRoute>} />
        <Route path="/incidents/:incidentId" element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst']}><IncidentDetail /></PrivateRoute>} />
        <Route path="/users"      element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst']}><UserProfile /></PrivateRoute>} />
        <Route path="/users/:userId" element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst']}><UserProfile /></PrivateRoute>} />
        <Route path="/heatmap"    element={<PrivateRoute roles={['admin','it_head','manager','team_lead']}><Heatmap /></PrivateRoute>} />
        <Route path="/assets"     element={<PrivateRoute roles={['admin','it_head','manager']}><Assets /></PrivateRoute>} />
        <Route path="/hunt"       element={<PrivateRoute roles={['admin','analyst','team_lead']}><Hunt /></PrivateRoute>} />
        <Route path="/connectors" element={<PrivateRoute roles={['admin','it_head','manager']}><Connectors /></PrivateRoute>} />
        <Route path="/audit"      element={<PrivateRoute roles={['admin','it_head','manager']}><Audit /></PrivateRoute>} />
        <Route path="/storage"    element={<PrivateRoute roles={['admin','it_head','manager','team_lead','employee']}><Storage /></PrivateRoute>} />
        <Route path="/settings"   element={<PrivateRoute roles={['admin','it_head']}><Settings /></PrivateRoute>} />
        <Route path="/manage/users" element={<PrivateRoute roles={['admin','it_head']}><UserManagement /></PrivateRoute>} />
        <Route path="/reports"       element={<PrivateRoute roles={['admin','it_head','manager']}><Reports /></PrivateRoute>} />
        <Route path="/agent-download" element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst','employee']}><AgentDownload /></PrivateRoute>} />
        <Route path="/file-scans"     element={<PrivateRoute roles={['admin','it_head','manager','team_lead','analyst','employee']}><FileScanHistory /></PrivateRoute>} />

        <Route path="*" element={<DefaultRedirect />} />
      </Routes>
    </BrowserRouter>
  )
}
