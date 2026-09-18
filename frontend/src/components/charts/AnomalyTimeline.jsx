import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
export default function AnomalyTimeline({ data }) {
  return (
    <div className="card">
      <div style={{ display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1rem' }}>
        <h3 style={{ fontSize:'16px',fontWeight:700 }}>Multi-Model Anomaly Trajectory (Signal A)</h3>
        <span style={{ fontSize:'12px',color:'#94a3b8' }}>Threshold: 0.80</span>
      </div>
      <div style={{ height:240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top:10,right:20,left:-20,bottom:0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
            <XAxis dataKey="timestamp" stroke="#94A3B8" fontSize={11} />
            <YAxis domain={[0,1]} stroke="#94A3B8" fontSize={11} />
            <Tooltip contentStyle={{ backgroundColor:'#0F172A',borderColor:'#334155',borderRadius:'8px',color:'#fff' }} />
            <Legend wrapperStyle={{ fontSize:'12px',paddingTop:'10px' }} />
            <Line type="monotone" dataKey="isolationForestScore" name="Isolation Forest" stroke="#38BDF8" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="lstmScore"            name="LSTM Autoencoder"  stroke="#A855F7" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="fusedSignalA"         name="Fused Signal A"    stroke="#EF4444" strokeWidth={3} dot={{ r:3 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
