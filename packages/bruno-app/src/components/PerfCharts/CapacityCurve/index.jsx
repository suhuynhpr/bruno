import React, { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { capacityCurvePoints } from '@usebruno/perf';
import { useTheme } from 'providers/Theme';
import StyledWrapper from './StyledWrapper';

echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, CanvasRenderer]);

const buildOption = (points, { unit, p95LimitMs }, theme) => ({
  grid: { left: 44, right: 44, top: 24, bottom: 20 },
  legend: { top: 0, left: 0, icon: 'rect', itemWidth: 10, itemHeight: 8 },
  xAxis: {
    type: 'category',
    data: points.map((point) => point.level),
    axisLabel: { formatter: (value) => `${value} ${unit}` },
    axisTick: { show: false }
  },
  yAxis: [
    { type: 'value', axisLabel: { formatter: (value) => `${value}ms` } },
    { type: 'value', axisLabel: { formatter: (value) => `${value}%` }, splitLine: { show: false } }
  ],
  tooltip: {
    trigger: 'axis',
    formatter: (series) => {
      const level = series[0].axisValue;
      return [`${level} ${unit}`, ...series.map((point) => `${point.seriesName}: ${point.value}${point.seriesIndex === 0 ? ' ms' : '%'}`)].join('<br/>');
    }
  },
  series: [
    {
      name: 'p95',
      type: 'line',
      data: points.map((point) => Math.round(point.p95Ms)),
      lineStyle: { color: theme.primary.solid, width: 2 },
      itemStyle: { color: theme.primary.solid },
      symbolSize: 7,
      markLine: Number.isFinite(p95LimitMs)
        ? {
            silent: true,
            symbol: 'none',
            label: { formatter: `limit ${p95LimitMs}ms`, position: 'insideEndTop' },
            lineStyle: { color: theme.colors.text.danger, type: 'dashed', width: 1 },
            data: [{ yAxis: p95LimitMs }]
          }
        : undefined
    },
    {
      name: 'error rate',
      type: 'line',
      yAxisIndex: 1,
      data: points.map((point) => Number((point.errorRate * 100).toFixed(2))),
      lineStyle: { color: theme.colors.text.danger, width: 1.5, type: 'dotted' },
      itemStyle: { color: theme.colors.text.danger },
      symbolSize: 6
    }
  ]
});

/**
 * Latency and error rate against load level, read off run history.
 *
 * One run answers "what happened at 100 users"; this answers "where does it break" — the knee of
 * the p95 line is the capacity, and it is only visible once the 10/50/100-user runs already in
 * history are drawn on one axis. Rendered only once two comparable load levels exist, since a
 * single point is a dot, not a curve.
 */
const CapacityCurve = ({ runs, thresholds }) => {
  const { displayedTheme, theme } = useTheme();
  const containerRef = useRef(null);
  const chartRef = useRef(null);

  const points = useMemo(() => capacityCurvePoints(runs), [runs]);
  const unit = (runs?.[0]?.config?.loadModel || 'vus') === 'rate' ? 'req/s' : 'VUs';
  const hasCurve = points.length >= 2;

  useEffect(() => {
    if (!hasCurve || !containerRef.current) return undefined;
    chartRef.current = echarts.init(containerRef.current, displayedTheme === 'dark' ? 'dark' : null);

    const handleResize = () => chartRef.current?.resize();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [displayedTheme, hasCurve]);

  useEffect(() => {
    if (hasCurve) chartRef.current?.setOption(buildOption(points, { unit, p95LimitMs: thresholds?.p95Ms }, theme));
  }, [points, unit, thresholds, theme, displayedTheme, hasCurve]);

  if (!hasCurve) return null;

  return (
    <StyledWrapper className="flex flex-col gap-1" data-testid="perf-capacity-curve">
      <div className="flex items-baseline justify-between">
        <span className="capacity-curve-title">Capacity curve</span>
        <span className="capacity-curve-note">latest comparable run per load level</span>
      </div>
      <div ref={containerRef} className="capacity-curve-canvas" />
    </StyledWrapper>
  );
};

export default CapacityCurve;
