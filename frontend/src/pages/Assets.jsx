import React from 'react';
import Sidebar from '../components/layout/Sidebar';

export default function Assets() {
  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar />
      <main style={{ padding: '2rem', flex: 1 }}>
        <h2>Assets Page</h2>
        <p>Empty starter canvas. Write your Assets code here.</p>
      </main>
    </div>
  );
}
