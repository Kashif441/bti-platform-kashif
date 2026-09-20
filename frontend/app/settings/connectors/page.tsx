"use client";
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default function ConnectorsPage() {
  const [status, setStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchStatus();
  }, []);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/v1/ingestion/status');
      const data = await res.json();
      setStatus(data);
    } catch (err) {
      console.error("Failed to fetch connector status", err);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: any) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('source', 'manual');

    try {
      const res = await fetch('/api/v1/ingestion/upload', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: formData
      });
      if (res.ok) {
        alert("File uploaded successfully");
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) return <div className="p-8">Loading connector status...</div>;

  return (
    <div className="p-8 space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Data Connectors</h1>
      <p className="text-muted-foreground">Monitor webhook health and ingestion queue delays.</p>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {status && Object.keys(status).map((connector) => (
          <Card key={connector}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium uppercase">{connector}</CardTitle>
              <Badge variant={status[connector].status === 'healthy' ? 'default' : 'destructive'}>
                {status[connector].status}
              </Badge>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{status[connector].queue_lag} <span className="text-sm text-muted-foreground font-normal">msgs lag</span></div>
              <p className="text-xs text-muted-foreground mt-1">
                Last event: {new Date(status[connector].last_event).toLocaleString()}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-8">
        <CardHeader>
          <CardTitle>Manual Data Upload</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Upload offline CSV or JSON logs manually as a fallback.</p>
          <div className="flex items-center gap-4">
            <input 
              type="file" 
              className="file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-violet-50 file:text-violet-700 hover:file:bg-violet-100" 
              onChange={handleFileUpload} 
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
