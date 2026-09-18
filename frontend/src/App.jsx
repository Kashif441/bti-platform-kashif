import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UserProfile from './pages/UserProfile';
import Incidents from './pages/Incidents';
import IncidentDetail from './pages/IncidentDetail';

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
        <Route path="*"                      element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
