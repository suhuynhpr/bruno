import React, { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { failureTimelineSeries } from '@usebruno/perf';
import { useTheme } from 'providers/Theme';
import StyledWrapper from './StyledWrapper';

echarts.use([BarChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

/** 5xx is the server giving up, 4xx is the request being refused, no status is the wire itself. */
const colorForLabel = (label, theme) => {
  if (label.startsWith('HTTP 5')) return theme.colors.text.danger;
  if (label.startsWith('HTTP 4')) return theme.colors.text.warning;
  return theme.colors.text.purple;
};

const buildOption = ({ rows, labels }, theme) => ({
  grid: { left: 28, right: 0, top: 24, bottom: 18 },
  legend: { top: 0, left: 0, icon: 'rect', itemWidth: 10, itemHeight: 8 },
  xAxis: {
    type: 'category',
    data: rows.map((row) => row.offsetSeconds),
    axisLabel: { formatter: (value) => `${value}s` },
    axisTick: { show: false }
  },
  yAxis: { type: 'value', minInterval: 1 },
  tooltip: {
    trigger: 'axis',
    formatter: (points) => {
      const failing = points.filter((point) => point.value > 0);
      if (!failing.length) return `${points[0].axisValue}s — no failures`;
      return [`${points[0].axisValue}s into the run`, ...failing.map((point) => `${point.seriesName}: ${point.value}`)].join('<br/>');
    }
  },
  series: labels.map((label) => ({
    name: label,
    type: 'bar',
    stack: 'failures',
    barCategoryGap: '20%',
    itemStyle: { color: colorForLabel(label, theme) },
    data: rows.map((row) => row.counts[label] || 0)
  }))
});

/**
 * When the failures happened, per second, colored by reason.
 *
 * The breakdown table says how many and where; this says whether they trickled through the whole
 * run or burst the moment the ramp-up crossed the server's capacity — which is the difference
 * between "flaky endpoint" and "saturation", and invisible in any aggregate number.
 */
const FailureTimeline = ({ timeline, startedAt }) => {
  const { displayedTheme, theme } = useTheme();
  const containerRef = useRef(null);
  const chartRef = useRef(null);

  const series = useMemo(
    () => failureTimelineSeries(timeline, { startMs: startedAt ?? null }),
    [timeline, startedAt]
  );
  const totalFailures = useMemo(
    () => series.rows.reduce((sum, row) => sum + Object.values(row.counts).reduce((s, n) => s + n, 0), 0),
    [series]
  );
  const hasFailures = series.rows.length > 0;

  useEffect(() => {
    if (!hasFailures || !containerRef.current) return undefined;
    chartRef.current = echarts.init(containerRef.current, displayedTheme === 'dark' ? 'dark' : null);

    const handleResize = () => chartRef.current?.resize();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [displayedTheme, hasFailures]);

  useEffect(() => {
    if (hasFailures) chartRef.current?.setOption(buildOption(series, theme));
  }, [series, theme, displayedTheme, hasFailures]);

  if (!hasFailures) return null;

  return (
    <StyledWrapper className="flex flex-col gap-1" data-testid="perf-failure-timeline">
      <div className="flex items-baseline justify-between">
        <span className="failure-timeline-title">Errors over time</span>
        <span className="failure-timeline-total">{totalFailures} failed</span>
      </div>
      <div ref={containerRef} className="failure-timeline-canvas" />
    </StyledWrapper>
  );
};

export default FailureTimeline;
