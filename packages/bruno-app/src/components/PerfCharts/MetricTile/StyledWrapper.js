import styled from 'styled-components';

// The tile is a fixed-row grid so a strip of them keeps its baselines aligned however long a label
// wraps or whether a hint is present — a metric strip that reflows as values stream in is unreadable.
const Wrapper = styled.div`
  position: relative;
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: 0.125rem;
  min-width: 0;
  padding: 0.625rem 0.75rem;
  overflow: hidden;
  border-radius: ${(props) => props.theme.border.radius.md};
  background-color: ${(props) => props.theme.background.surface0};
  border: 1px solid ${(props) => props.theme.border.border1};

  .metric-tile-spark {
    position: absolute;
    inset: auto 0 0 0;
    width: 100%;
    height: 46%;
    pointer-events: none;
  }

  .spark-line {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    opacity: 0.55;
  }

  .spark-area {
    fill: currentColor;
    stroke: none;
    opacity: 0.09;
  }

  .metric-tile-label {
    position: relative;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .metric-tile-value {
    position: relative;
    display: flex;
    align-items: baseline;
    gap: 0.15rem;
    /* Tabular figures stop the number shifting sideways as digits change mid-run. */
    font-variant-numeric: tabular-nums;
    font-size: 1.375rem;
    font-weight: 600;
    line-height: 1.1;
    color: ${(props) => props.theme.text};
  }

  .metric-tile-unit {
    font-size: 0.75rem;
    font-weight: 500;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .metric-tile-hint {
    position: relative;
    font-size: 0.625rem;
    min-height: 0.875rem;
    color: ${(props) => props.theme.colors.text.subtext0};
    opacity: 0.75;
  }

  /* The headline reading of a flow carries the scale contrast; its siblings stay quiet. */
  &.emphasis-lead .metric-tile-value {
    font-size: 1.75rem;
  }

  &.state-neutral {
    color: ${(props) => props.theme.colors.text.subtext1};
  }

  &.state-good {
    color: ${(props) => props.theme.colors.text.green};

    .metric-tile-value {
      color: ${(props) => props.theme.colors.text.green};
    }
  }

  &.state-breach {
    color: ${(props) => props.theme.colors.text.danger};
    border-color: ${(props) => props.theme.colors.text.danger};

    .metric-tile-value,
    .metric-tile-hint {
      color: ${(props) => props.theme.colors.text.danger};
      opacity: 1;
    }
  }

  &.state-live {
    color: ${(props) => props.theme.primary.solid};
  }
`;

export default Wrapper;
