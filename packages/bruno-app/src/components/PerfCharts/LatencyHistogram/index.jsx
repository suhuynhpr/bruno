import React, { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { bucketDistribution } from '@usebruno/perf';
import { useTheme } from 'providers/Theme';
import StyledWrapper from './StyledWrapper';

echarts.use([BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

const formatBound = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}s` : `${ms}ms`);

// The overflow bin has no upper bound, so it reads as "everything from here up".
const binLabel = ({ fromMs, toMs }) => (toMs === null ? `${formatBound(fromMs)}+` : `${formatBound(fromMs)}–${formatBound(toMs)}`);

const buildOption = (bins, color, axisColor) => ({
  grid: { left: 0, right: 0, top: 6, bottom: 18, containLabel: false },
  xAxis: {
    type: 'category',
    data: bins.map(binLabel),
    axisTick: { show: false },
    axisLine: { lineStyle: { color: axisColor } },
    // Every bin labelled would overlap; the ends carry the range and the tooltip carries the rest.
    axisLabel: {
      color: axisColor,
      fontSize: 9,
      interval: Math.max(0, Math.ceil(bins.length / 4) - 1),
      hideOverlap: true
    }
  },
  yAxis: { type: 'value', show: false },
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'shadow' },
    formatter: ([point]) => `${point.name}<br/>${point.value} request${point.value === 1 ? '' : 's'}`
  },
  series: [{ type: 'bar', data: bins.map((bin) => bin.count), itemStyle: { color }, barCategoryGap: '12%' }]
});

/**
 * How the run's response times were actually distributed.
 *
 * Averages and percentiles describe a distribution as if it had one peak. A service whose latency
 * depends on a warm cache has two, and no percentile can show that — p95 lands on the slow peak,
 * the average lands in the empty space between them, and neither reading says the population is
 * split. The histogram is the only view in the panel where that shape is visible.
 *
 * The bins come from the same bucket counts the percentiles are read off, so the chart and the
 * tiles can never disagree.
 */
const LatencyHistogram = ({ stats }) => {
  const { displayedTheme, theme } = useTheme();
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  // Memoized because it is both rendered and an effect dependency — recomputing it per render would
  // give the effect a new identity every time and re-issue setOption on every streamed point.
  const bins = useMemo(() => bucketDistribution(stats), [stats]);
  const hasBins = bins.length > 0;

  // `hasBins` is a dependency, not just a guard: the canvas is absent from the DOM until the first
  // request arrives, so an init keyed only on the theme would never see a container to attach to.
  useEffect(() => {
    if (!hasBins || !containerRef.current) return undefined;
    chartRef.current = echarts.init(containerRef.current, displayedTheme === 'dark' ? 'dark' : null);

    const handleResize = () => chartRef.current?.resize();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [displayedTheme, hasBins]);

  useEffect(() => {
    chartRef.current?.setOption(
      buildOption(bins, theme.primary.solid, theme.colors.text.subtext0),
      // Replacing rather than merging: a shorter bin list would otherwise keep the previous run's
      // trailing categories on the axis.
      { notMerge: true }
    );
  }, [bins, displayedTheme, theme.primary.solid, theme.colors.text.subtext0]);

  if (!hasBins) return null;

  return (
    <StyledWrapper className="flex flex-col gap-1" data-testid="perf-latency-histogram">
      <div className="flex items-baseline justify-between">
        <span className="histogram-title">Response time distribution</span>
        <span className="histogram-hint">{bins.length} bins</span>
      </div>
      <div ref={containerRef} className="histogram-canvas" />
    </StyledWrapper>
  );
};

export default LatencyHistogram;
