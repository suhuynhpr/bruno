import React from 'react';
import StyledWrapper from './StyledWrapper';
import { buildSparkline, SPARKLINE_VIEWBOX } from './sparkline';

/**
 * One reading from a run — the number first, its own trend behind it, and the threshold it is
 * measured against underneath. `state` carries meaning rather than decoration: only a value that
 * passed or breached a declared threshold is coloured, so a screen of tiles reads as one signal.
 */
const MetricTile = ({ label, value, unit = '', series, state = 'neutral', hint, emphasis = 'normal', testId }) => {
  const sparkline = buildSparkline(series);

  return (
    <StyledWrapper className={`metric-tile state-${state} emphasis-${emphasis}`} data-testid={testId}>
      {sparkline && (
        <svg
          className="metric-tile-spark"
          viewBox={`0 0 ${SPARKLINE_VIEWBOX.width} ${SPARKLINE_VIEWBOX.height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path className="spark-area" d={sparkline.area} />
          <path className="spark-line" d={sparkline.line} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <span className="metric-tile-label">{label}</span>
      <span className="metric-tile-value">
        {value}
        {unit && <span className="metric-tile-unit">{unit}</span>}
      </span>
      <span className="metric-tile-hint">{hint || ' '}</span>
    </StyledWrapper>
  );
};

export default MetricTile;
