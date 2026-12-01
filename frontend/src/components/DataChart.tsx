'use client';

import React, { useState, useMemo, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { BarChart2, TrendingUp, PieChart, Activity } from 'lucide-react';
import { ChartSpec } from '@/types';

const Plot = dynamic(() => import('react-plotly.js'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-72 flex items-center justify-center text-xs opacity-50">
      Rendering chart...
    </div>
  ),
});

interface DataChartProps {
  chart: ChartSpec;
  theme?: 'light' | 'dark';
}

type SupportedChartType = 'bar' | 'line' | 'pie' | 'scatter';

const EDITORIAL_PALETTE = [
  '#1D4ED8',
  '#475569',
  '#15803D',
  '#C2410C',
  '#B45309',
  '#0F766E',
  '#334155',
  '#64748B',
];

export const DataChart: React.FC<DataChartProps> = ({ chart, theme = 'light' }) => {
  const { chart_type, title, x_column, y_column, data } = chart;

  const availableColumns = useMemo(() => {
    if (!data || data.length === 0) return [];
    return Object.keys(data[0]);
  }, [data]);

  const initialType: SupportedChartType =
    chart_type === 'line' || chart_type === 'pie' || chart_type === 'scatter'
      ? chart_type
      : 'bar';

  const [activeChartType, setActiveChartType] = useState<SupportedChartType>(initialType);

  useEffect(() => {
    setActiveChartType(
      chart_type === 'line' || chart_type === 'pie' || chart_type === 'scatter'
        ? chart_type
        : 'bar'
    );
  }, [chart_type]);

  const selectedX = x_column || availableColumns[0] || '';
  const selectedY = y_column || availableColumns[1] || availableColumns[0] || '';
  const isLight = theme === 'light';
  const primarySeriesColor = isLight ? '#1D4ED8' : '#3B82F6';

  const plotData = useMemo(() => {
    if (!data || data.length === 0 || !selectedX) return null;

    const xVals = data.map((d) => d[selectedX]);
    const yVals = selectedY ? data.map((d) => d[selectedY]) : [];

    switch (activeChartType) {
      case 'pie':
        return [
          {
            type: 'pie' as const,
            labels: xVals,
            values: yVals,
            hoverinfo: 'label+percent+value',
            textinfo: 'label+percent',
            hole: 0.42,
            marker: {
              colors: EDITORIAL_PALETTE,
              line: { color: isLight ? '#ffffff' : '#16181B', width: 1.5 },
            },
          },
        ];

      case 'line':
        return [
          {
            type: 'scatter' as const,
            mode: 'lines+markers' as const,
            x: xVals,
            y: yVals,
            line: { color: primarySeriesColor, width: 2.5 },
            marker: { color: primarySeriesColor, size: 6 },
            hoverinfo: 'x+y' as const,
          },
        ];

      case 'scatter':
        return [
          {
            type: 'scatter' as const,
            mode: 'markers' as const,
            x: xVals,
            y: yVals,
            marker: {
              color: primarySeriesColor,
              size: 9,
              opacity: 0.85,
              line: { color: isLight ? '#ffffff' : '#16181B', width: 1 },
            },
          },
        ];

      case 'bar':
      default:
        return [
          {
            type: 'bar' as const,
            x: xVals,
            y: yVals,
            marker: {
              color: primarySeriesColor,
              opacity: 0.92,
            },
          },
        ];
    }
  }, [activeChartType, data, selectedX, selectedY, isLight, primarySeriesColor]);

  if (!plotData) return null;

  const chartTypes: { id: SupportedChartType; label: string; icon: any }[] = [
    { id: 'bar', label: 'Bar', icon: BarChart2 },
    { id: 'line', label: 'Line', icon: TrendingUp },
    { id: 'pie', label: 'Pie', icon: PieChart },
    { id: 'scatter', label: 'Scatter', icon: Activity },
  ];

  return (
    <div
      className={`w-full my-5 rounded-xl border overflow-hidden transition-colors ${
        isLight
          ? 'bg-white border-[#E6E5E0]'
          : 'bg-[#16181B] border-[#26292E]'
      }`}
    >
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
          isLight ? 'border-[#EFEEE9]' : 'border-[#22252A]'
        }`}
      >
        <h4
          className={`text-[13px] font-semibold tracking-tight ${
            isLight ? 'text-[#161614]' : 'text-[#F2F2EF]'
          }`}
        >
          {title || `${selectedY} by ${selectedX}`}
        </h4>

        <div
          className={`inline-flex items-center p-0.5 rounded-lg border ${
            isLight ? 'bg-[#F3F2EE] border-[#E6E5E0]' : 'bg-[#121417] border-[#26292E]'
          }`}
        >
          {chartTypes.map((ct) => {
            const Icon = ct.icon;
            const active = activeChartType === ct.id;
            return (
              <button
                key={ct.id}
                type="button"
                onClick={() => setActiveChartType(ct.id)}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  active
                    ? isLight
                      ? 'bg-white text-[#161614] border border-[#E6E5E0]'
                      : 'bg-[#22252A] text-[#F2F2EF]'
                    : isLight
                    ? 'text-[#6E6D68] hover:text-[#161614]'
                    : 'text-[#8E9299] hover:text-[#F2F2EF]'
                }`}
                title={`View as ${ct.label}`}
              >
                <Icon className="w-3 h-3" />
                <span>{ct.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3 w-full min-h-[300px]">
        <Plot
          data={plotData as any}
          layout={{
            autosize: true,
            margin: { l: 52, r: 20, t: 16, b: 56 },
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            font: {
              family: '-apple-system, BlinkMacSystemFont, Inter, Segoe UI, sans-serif',
              color: isLight ? '#5C5B57' : '#A0A3A9',
              size: 11,
            },
            xaxis: {
              gridcolor: isLight ? '#EFEEE9' : '#22252A',
              tickangle: -20,
              zerolinecolor: isLight ? '#E6E5E0' : '#2C3038',
            },
            yaxis: {
              gridcolor: isLight ? '#EFEEE9' : '#22252A',
              zerolinecolor: isLight ? '#E6E5E0' : '#2C3038',
            },
          }}
          useResizeHandler={true}
          style={{ width: '100%', height: '300px' }}
          config={{
            responsive: true,
            displayModeBar: 'hover',
            displaylogo: false,
            modeBarButtonsToRemove: ['lasso2d', 'select2d'],
          }}
        />
      </div>
    </div>
  );
};
