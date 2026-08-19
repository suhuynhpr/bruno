import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { useTheme } from 'providers/Theme';
import StyledWrapper from './StyledWrapper';

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

const buildOption = (values, color, formatValue, unit) => ({
  grid: { left: 0, right: 0, top: 4, bottom: 0, containLabel: false },
  xAxis: { type: 'category', show: false, data: values.map((_, index) => index) },
  yAxis: { type: 'value', show: false, min: 0 },
  tooltip: {
    trigger: 'axis',
    formatter: ([point]) => `${formatValue(point.value)}${unit}`
  },
  series: [
    {
      type: 'line',
      data: values,
      showSymbol: false,
      smooth: true,
      lineStyle: { color, width: 1.5 },
      areaStyle: { color, opacity: 0.12 }
    }
  ]
});

const LiveChart = ({ title, values, formatValue = (v) => v, unit = '' }) => {
  const { displayedTheme, theme } = useTheme();
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const latestValue = values.length ? values[values.length - 1] : 0;

  useEffect(() => {
    if (!containerRef.current) return undefined;
    chartRef.current = echarts.init(containerRef.current, displayedTheme === 'dark' ? 'dark' : null);

    const handleResize = () => chartRef.current?.resize();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [displayedTheme]);

  useEffect(() => {
    chartRef.current?.setOption(buildOption(values, theme.primary.solid, formatValue, unit));
  }, [values, formatValue, unit, displayedTheme, theme.primary.solid]);

  return (
    <StyledWrapper className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between">
        <span className="live-chart-title">{title}</span>
        <span className="live-chart-value">
          {formatValue(latestValue)}
          {unit}
        </span>
      </div>
      <div ref={containerRef} className="live-chart-canvas" />
    </StyledWrapper>
  );
};

export default LiveChart;
