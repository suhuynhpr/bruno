import { buildSparkline, SPARKLINE_VIEWBOX } from './sparkline';

describe('buildSparkline', () => {
  it('returns null below two points, since a single reading has no trend to draw', () => {
    expect(buildSparkline([])).toBeNull();
    expect(buildSparkline([42])).toBeNull();
    expect(buildSparkline(undefined)).toBeNull();
  });

  it('spans the full viewBox width regardless of how many points arrive', () => {
    const { line } = buildSparkline([1, 5, 3, 9]);
    const xs = line.slice(1).split('L').map((pair) => Number(pair.split(',')[0]));

    expect(xs[0]).toBe(0);
    expect(xs[xs.length - 1]).toBe(SPARKLINE_VIEWBOX.width);
  });

  it('puts the series maximum at the top and the minimum at the bottom', () => {
    const { line } = buildSparkline([10, 30, 20]);
    const ys = line.slice(1).split('L').map((pair) => Number(pair.split(',')[1]));

    expect(ys[1]).toBe(0);
    expect(ys[0]).toBe(SPARKLINE_VIEWBOX.height);
  });

  // Latency and throughput series sit far from zero. Scaling from zero would flatten every one of
  // them against the top edge, so the range is the series' own min..max.
  it('scales to the series range, not to zero', () => {
    const { line } = buildSparkline([1000, 1002]);
    const ys = line.slice(1).split('L').map((pair) => Number(pair.split(',')[1]));

    expect(ys[0]).toBe(SPARKLINE_VIEWBOX.height);
    expect(ys[1]).toBe(0);
  });

  it('draws a flat series through the middle rather than pinning it to an edge', () => {
    const { line } = buildSparkline([7, 7, 7]);
    const ys = line.slice(1).split('L').map((pair) => Number(pair.split(',')[1]));

    expect(new Set(ys)).toEqual(new Set([SPARKLINE_VIEWBOX.height / 2]));
  });

  it('ignores non-finite readings rather than emitting NaN coordinates', () => {
    const { line, area } = buildSparkline([1, Number.NaN, 3, Infinity]);

    expect(line).not.toMatch(/NaN/);
    expect(area).not.toMatch(/NaN/);
  });

  it('closes the area path along the baseline so the fill sits under the line', () => {
    const { area } = buildSparkline([1, 4]);

    expect(area.startsWith(`M0,${SPARKLINE_VIEWBOX.height}`)).toBe(true);
    expect(area.endsWith(`L${SPARKLINE_VIEWBOX.width},${SPARKLINE_VIEWBOX.height} Z`)).toBe(true);
  });
});
