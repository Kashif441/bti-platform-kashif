import React from 'react';
import Sidebar from '../components/layout/Sidebar';

export default function Settings() {
  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar />
      <main style={{ padding: '2rem', flex: 1 }}>
        <h2>Settings Page</h2>
        <p>Empty starter canvas. Write your Settings code here.</p>
      </main>
    </div>
  );
}
