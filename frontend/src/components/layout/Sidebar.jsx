import React from 'react';
import { Link } from 'react-router-dom';

export default function Sidebar() {
  return (
    <nav style={{ width: '200px', padding: '1rem', borderRight: '1px solid #ccc', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <strong>BTI Navigation</strong>
      <Link to="/dashboard">Dashboard</Link>
      <Link to="/users/USR-8492">User Profile (UBA)</Link>
      <Link to="/incidents">Incidents</Link>
      <Link to="/alerts">Alerts</Link>
      <Link to="/hunt">Threat Hunt</Link>
      <Link to="/heatmap">Heatmap</Link>
      <Link to="/assets">Assets</Link>
      <Link to="/audit">Audit</Link>
      <Link to="/storage">Storage</Link>
      <Link to="/settings">Settings</Link>
      <Link to="/login">Login</Link>
    </nav>
  );
}
