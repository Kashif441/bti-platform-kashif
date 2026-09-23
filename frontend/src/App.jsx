// src/App.jsx
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UserProfile from './pages/UserProfile';
import Incidents from './pages/Incidents';
import IncidentDetail from './pages/IncidentDetail';
import Hunt    from './pages/Hunt';
import Heatmap from './pages/Heatmap';
import Assets  from './pages/Assets';
import Alerts  from './pages/Alerts';
import Audit   from './pages/Audit';
import Storage from './pages/Storage';
import Settings from './pages/Settings'; // <--- ADD THIS IMPORT

const PrivateRoute = ({ children }) =>
  localStorage.getItem('bti_token') ? children : <Navigate to="/login" replace />;

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login"                 element={<Login />} />
        <Route path="/dashboard"             element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        <Route path="/users/:userId"         element={<PrivateRoute><UserProfile /></PrivateRoute>} />
        <Route path="/incidents"             element={<PrivateRoute><Incidents /></PrivateRoute>} />
        <Route path="/incidents/:incidentId" element={<PrivateRoute><IncidentDetail /></PrivateRoute>} />
        <Route path="/hunt"                  element={<PrivateRoute><Hunt /></PrivateRoute>} />
        <Route path="/heatmap"               element={<PrivateRoute><Heatmap /></PrivateRoute>} />
        <Route path="/assets"                element={<PrivateRoute><Assets /></PrivateRoute>} />
        <Route path="/alerts"                element={<PrivateRoute><Alerts /></PrivateRoute>} />
        <Route path="/audit"                 element={<PrivateRoute><Audit /></PrivateRoute>} />
        <Route path="/storage"               element={<PrivateRoute><Storage /></PrivateRoute>} />
        <Route path="/settings"              element={<PrivateRoute><Settings /></PrivateRoute>} />
        <Route path="/settings/connectors"   element={<PrivateRoute><Settings /></PrivateRoute>} />
        <Route path="*"                      element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
