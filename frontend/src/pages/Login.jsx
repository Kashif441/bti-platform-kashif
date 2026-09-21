import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault(); setLoading(true); setError('');
    try {
      const payload = { email: username, password: password };
      const res = await api.post('/auth/login', payload);
      localStorage.setItem('bti_token', res.data.access_token);
      navigate('/dashboard');
    } catch { setError('Invalid credentials. Please try again.'); }
    finally { setLoading(false); }
  };

  return (
    <div style={{ display:'flex',alignItems:'center',justifyContent:'center',minHeight:'100vh' }}>
      <div className="card" style={{ width:'400px' }}>
        <h1 style={{ fontSize:'24px',fontWeight:800,textAlign:'center',marginBottom:'8px' }}>
          🛡 BTI Platform
        </h1>
        <p style={{ color:'#94a3b8',textAlign:'center',marginBottom:'2rem',fontSize:'13px' }}>
          Behavioral Threat Intelligence — Analyst Login
        </p>
        {error && (
          <div style={{ background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.3)',
            color:'#ef4444',padding:'10px 14px',borderRadius:'8px',fontSize:'13px',marginBottom:'1rem' }}>
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom:'1rem' }}>
            <label style={{ fontSize:'13px',color:'#94a3b8',display:'block',marginBottom:'6px' }}>Username</label>
            <input type="text" value={username} onChange={e=>setUsername(e.target.value)}
              placeholder="analyst@bti.local"
              style={{ width:'100%',padding:'10px 12px',background:'#1e293b',border:'1px solid #334155',
                borderRadius:'8px',color:'#f1f5f9',fontSize:'14px',outline:'none' }} />
          </div>
          <div style={{ marginBottom:'1.5rem' }}>
            <label style={{ fontSize:'13px',color:'#94a3b8',display:'block',marginBottom:'6px' }}>Password</label>
            <input type="password" value={password} onChange={e=>setPassword(e.target.value)}
              placeholder="••••••••"
              style={{ width:'100%',padding:'10px 12px',background:'#1e293b',border:'1px solid #334155',
                borderRadius:'8px',color:'#f1f5f9',fontSize:'14px',outline:'none' }} />
          </div>
          <button type="submit" className="btn btn-primary"
            style={{ width:'100%',padding:'12px',fontSize:'14px' }} disabled={loading}>
            {loading ? 'Authenticating...' : 'Sign In →'}
          </button>
        </form>
      </div>
    </div>
  );
}
