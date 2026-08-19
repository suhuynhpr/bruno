// A tile's sparkline is drawn as inline SVG rather than a chart library instance: a finished run
// renders one tile per metric per flow, and standing up ~25 echarts canvases to draw ~25 polylines
// costs far more than the paths themselves.

export const SPARKLINE_VIEWBOX = { width: 100, height: 28 };

/**
 * Maps a value series onto the tile's viewBox, returning the stroke path and the same path closed
 * along the baseline for the fill. Y is inverted because SVG grows downward.
 *
 * The vertical range is the series' own min..max, not 0..max — these series are latency and
 * throughput readings that sit far from zero, and anchoring at zero flattens every one of them
 * into a straight line at the top of the tile.
 */
export const buildSparkline = (values) => {
  const points = (values || []).filter((value) => Number.isFinite(value));
  if (points.length < 2) return null;

  const { width, height } = SPARKLINE_VIEWBOX;
  const min = Math.min(...points);
  const max = Math.max(...points);
  // A flat series has no range to scale by; drawing it mid-height reads as "steady" rather than
  // pinning it to an arbitrary edge.
  const span = max - min || 1;
  const stepX = width / (points.length - 1);

  const coords = points.map((value, index) => {
    const x = index * stepX;
    const y = max === min ? height / 2 : height - ((value - min) / span) * height;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  return {
    line: `M${coords.join('L')}`,
    area: `M0,${height} L${coords.join('L')} L${width},${height} Z`
  };
};
