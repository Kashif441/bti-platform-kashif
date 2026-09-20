"use client";
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import RiskHeatmapGrid from '@/components/charts/RiskHeatmapGrid';
import { RefreshCw } from 'lucide-react';

export default function HeatmapPage() {
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetchHeatmap(false);
  }, []);

  const fetchHeatmap = async (force: boolean) => {
    if (force) setRefreshing(true);
    try {
      const endpoint = force ? '/api/v1/heatmap/refresh' : '/api/v1/heatmap/departments';
      const res = await fetch(endpoint, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
      });
      if (res.ok) {
        const data = await res.json();
        setDepartments(data);
      }
    } catch (err) {
      console.error("Failed to fetch heatmap", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  if (loading) return <div className="p-8">Loading heatmap data...</div>;

  return (
    <div className="p-8 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Departmental Risk Heatmap</h1>
          <p className="text-muted-foreground">Aggregated organizational threat visibility based on computed risk scores.</p>
        </div>
        <Button 
          variant="outline" 
          onClick={() => fetchHeatmap(true)} 
          disabled={refreshing}
        >
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh Data
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Organization Overview</CardTitle>
          <CardDescription>Real-time cross-table risk aggregation from ML scoring engine.</CardDescription>
        </CardHeader>
        <CardContent>
          <RiskHeatmapGrid data={departments} />
        </CardContent>
      </Card>
      
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {departments.map(dept => (
          <Card key={dept.department}>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">{dept.department}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">
                {dept.avg_risk_score.toFixed(1)}
              </div>
              <p className="text-sm text-muted-foreground mt-1">Average Risk Score</p>
              
              <div className="mt-4 flex justify-between text-sm">
                <span>Total Users: {dept.total_users}</span>
                <span className="text-red-500 font-medium">High Risk: {dept.high_risk_users}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
