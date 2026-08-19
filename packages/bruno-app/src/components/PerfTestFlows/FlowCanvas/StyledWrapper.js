import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.75rem;

  .perf-canvas {
    position: relative;
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.md};
    overflow: hidden;

    /* react-flow paints its own colorMode background; the canvas should sit on the app theme. */
    .react-flow {
      --xy-background-color: ${(props) => props.theme.background.base};
      --xy-edge-stroke: ${(props) => props.theme.border.border1};
      --xy-edge-stroke-selected: ${(props) => props.theme.primary.solid};
      --xy-attribution-background-color: transparent;
    }

    .react-flow__edge-text {
      font-size: 0.625rem;
      fill: ${(props) => props.theme.colors.text.subtext0};
    }

    .react-flow__edge-textbg {
      fill: ${(props) => props.theme.background.base};
    }

    .react-flow__edge.perf-edge-traffic .react-flow__edge-path {
      stroke: ${(props) => props.theme.primary.solid};
      stroke-width: 1.5;
    }

    .react-flow__edge.perf-edge-add .react-flow__edge-path {
      stroke-dasharray: 4 4;
      opacity: 0.55;
    }

    /* Capture edges leave from the bottom of a node and bow under the lane, so the data
       dependency reads apart from the execution order the straight edges carry. */
    .react-flow__edge.perf-edge-capture .react-flow__edge-path {
      stroke: ${(props) => props.theme.colors.text.purple};
      stroke-dasharray: 4 3;
    }

    .react-flow__edge.perf-edge-capture .react-flow__edge-text {
      fill: ${(props) => props.theme.colors.text.purple};
    }

    .react-flow__handle {
      width: 7px;
      height: 7px;
      border: 1px solid ${(props) => props.theme.border.border1};
      background-color: ${(props) => props.theme.background.surface0};
    }

    .react-flow__handle.perf-capture-handle {
      width: 5px;
      height: 5px;
      border-color: ${(props) => props.theme.colors.text.purple};

      &.is-out {
        left: 65%;
      }

      &.is-in {
        left: 35%;
      }
    }
  }

  .perf-node {
    min-width: 12rem;
    max-width: 15rem;
    padding: 0.5rem 0.625rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.md};
    background-color: ${(props) => props.theme.background.surface0};
    color: ${(props) => props.theme.text};
  }

  .perf-load-node {
    min-width: 9rem;
    border-color: ${(props) => props.theme.primary.solid};
  }

  .perf-step-node {
    cursor: pointer;

    &.is-selected {
      border-color: ${(props) => props.theme.primary.solid};
      box-shadow: 0 0 0 2px ${(props) => rgba(props.theme.primary.solid, 0.25)};
    }

    &.is-ok {
      border-color: ${(props) => rgba(props.theme.colors.text.green, 0.6)};
    }

    &.is-warn {
      border-color: ${(props) => props.theme.colors.text.warning};
    }

    &.is-breach {
      border-color: ${(props) => props.theme.colors.text.danger};
      box-shadow: 0 0 0 2px ${(props) => rgba(props.theme.colors.text.danger, 0.2)};
      animation: perf-flow-canvas-breach-pulse 1.6s ease-in-out infinite;
    }
  }

  @keyframes perf-flow-canvas-breach-pulse {
    0%,
    100% {
      box-shadow: 0 0 0 2px ${(props) => rgba(props.theme.colors.text.danger, 0.15)};
    }

    50% {
      box-shadow: 0 0 0 5px ${(props) => rgba(props.theme.colors.text.danger, 0.35)};
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .perf-step-node.is-breach {
      animation: none;
    }
  }

  .perf-canvas-empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.625rem;
    text-align: center;
    /* The pane underneath still pans and zooms; only the hint itself should catch the pointer. */
    pointer-events: none;

    p {
      max-width: 24rem;
      font-size: ${(props) => props.theme.font.size.sm};
      color: ${(props) => props.theme.colors.text.subtext0};
    }
  }

  .perf-canvas-empty-add {
    pointer-events: auto;
    padding: 0.3rem 0.75rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.md};
    border: 1px dashed ${(props) => props.theme.primary.solid};
    color: ${(props) => props.theme.primary.text};

    &:hover {
      background-color: ${(props) => rgba(props.theme.primary.solid, 0.1)};
    }
  }

  .perf-node-row {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    min-width: 0;
  }

  .perf-node-title {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  .perf-node-subline {
    font-size: 0.6875rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .perf-step-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
    margin-left: auto;
  }

  .perf-step-move {
    display: inline-flex;
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover:not(:disabled) {
      color: ${(props) => props.theme.text};
    }

    &:disabled {
      opacity: 0.3;
      cursor: default;
    }
  }

  .perf-node-duplicate {
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .perf-node-remove {
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }

  .perf-step-index {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.1rem;
    height: 1.1rem;
    font-size: 0.625rem;
    font-variant-numeric: tabular-nums;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.subtext0};
    background-color: ${(props) => props.theme.background.mantle};
  }

  .perf-step-state-dot {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: 50%;

    &.is-ok {
      background-color: ${(props) => props.theme.colors.text.green};
    }

    &.is-warn {
      background-color: ${(props) => props.theme.colors.text.warning};
    }

    &.is-breach {
      background-color: ${(props) => props.theme.colors.text.danger};
    }
  }

  .perf-step-ws-tag {
    flex-shrink: 0;
    padding: 0 0.25rem;
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    border-radius: 2px;
    color: ${(props) => props.theme.primary.text};
    background-color: ${(props) => rgba(props.theme.primary.solid, 0.16)};
  }

  .perf-step-badges {
    flex-wrap: wrap;
    margin-top: 0.3rem;
  }

  .perf-step-badge {
    padding: 0.05rem 0.35rem;
    font-size: 0.625rem;
    white-space: nowrap;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.subtext0};
    background-color: ${(props) => props.theme.background.mantle};
  }

  .perf-step-live {
    gap: 0.625rem;
    margin-top: 0.3rem;
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .perf-flow-name-input {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    padding: 0.15rem 0.3rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: transparent;
    border: 1px solid transparent;
    color: ${(props) => props.theme.text};

    &:hover:not(:disabled) {
      border-color: ${(props) => props.theme.border.border1};
    }

    &:focus {
      outline: none;
      border-color: ${(props) => props.theme.input.focusBorder};
    }
  }

  .perf-flow-weight-input {
    width: 3rem;
    padding: 0.15rem 0.3rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.text};
  }

  .perf-flow-weight-bar {
    height: 2px;
    margin-top: 0.375rem;
    border-radius: 999px;
    background-color: ${(props) => props.theme.border.border0};

    .perf-flow-weight-bar-fill {
      height: 100%;
      border-radius: 999px;
      background-color: ${(props) => props.theme.primary.solid};
      transition: width 120ms ease-out;
    }
  }

  .perf-add-step-node {
    min-width: 10rem;
    padding: 0.25rem;
    border-style: dashed;
    background-color: transparent;
  }

  .perf-add-step-select {
    width: 100%;
    font-size: ${(props) => props.theme.font.size.xs};
    padding: 0.25rem 0.3rem;
    border: none;
    background-color: transparent;
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .perf-canvas-drawer {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.md};
    background-color: ${(props) => props.theme.background.surface0};
  }

  .perf-canvas-drawer-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .perf-canvas-drawer-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .perf-canvas-drawer-close {
    flex-shrink: 0;
    margin-left: auto;
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }
`;

export default Wrapper;
