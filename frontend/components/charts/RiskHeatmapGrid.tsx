"use client";
import React from 'react';
import { ResponsiveContainer, Treemap } from 'recharts';

// Custom content for Treemap to show department name and score
const CustomizedContent = (props: any) => {
  const { root, depth, x, y, width, height, index, payload, colors, rank, name, value, status } = props;

  let fill = '#10b981'; // Green (Low)
  if (value >= 75) {
    fill = '#ef4444'; // Red (Critical)
  } else if (value >= 40) {
    fill = '#f59e0b'; // Yellow (Moderate)
  }

  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        style={{
          fill,
          stroke: '#fff',
          strokeWidth: 2,
          strokeOpacity: 1,
        }}
      />
      {width > 50 && height > 30 && (
        <text
          x={x + width / 2}
          y={y + height / 2 - 7}
          textAnchor="middle"
          fill="#fff"
          fontSize={14}
          fontWeight="bold"
        >
          {name}
        </text>
      )}
      {width > 50 && height > 50 && (
        <text
          x={x + width / 2}
          y={y + height / 2 + 10}
          textAnchor="middle"
          fill="#fff"
          fontSize={12}
        >
          {value.toFixed(1)}
        </text>
      )}
    </g>
  );
};

export default function RiskHeatmapGrid({ data }: { data: any[] }) {
  // Treemap expects data in a specific hierarchy
  const treeData = [
    {
      name: 'Organization',
      children: data.map(d => ({
        name: d.department,
        value: d.avg_risk_score || 1, // Treemap needs >0 value to render a box
        status: d.status
      }))
    }
  ];

  if (!data || data.length === 0) {
    return <div className="h-64 flex items-center justify-center text-muted-foreground">No heatmap data available</div>;
  }

  return (
    <div className="h-96 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={treeData}
          dataKey="value"
          ratio={4 / 3}
          stroke="#fff"
          fill="#8884d8"
          content={<CustomizedContent />}
        />
      </ResponsiveContainer>
    </div>
  );
}
