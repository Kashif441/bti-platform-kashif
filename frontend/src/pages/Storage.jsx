import React from 'react';
import Sidebar from '../components/layout/Sidebar';

export default function Storage() {
  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar />
      <main style={{ padding: '2rem', flex: 1 }}>
        <h2>Storage Page</h2>
        <p>Empty starter canvas. Write your Storage code here.</p>
      </main>
    </div>
  );
}
