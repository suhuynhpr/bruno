import styled from 'styled-components';
import { rgba } from 'polished';

// Four hues rather than one ramp: the slices are different kinds of time, not degrees of the same
// thing, and the legend has to be readable against the bar at a glance.
const Wrapper = styled.div`
  padding: 0.625rem 0.75rem;
  border-radius: ${(props) => props.theme.border.radius.md};
  background-color: ${(props) => props.theme.background.surface0};
  border: 1px solid ${(props) => props.theme.border.border1};

  .phases-title {
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .phases-total {
    font-variant-numeric: tabular-nums;
    font-size: ${(props) => props.theme.font.size.base};
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .phases-bar {
    display: flex;
    height: 1.5rem;
    overflow: hidden;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.background.crust};
  }

  .phases-slice {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    transition: flex-grow 240ms ease-out;
  }

  .phases-slice-label {
    font-size: 0.625rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.colors.text.white};
    white-space: nowrap;
  }

  .slice-blockedMs {
    background-color: ${(props) => props.theme.colors.text.warning};
  }

  .slice-sendingMs {
    background-color: ${(props) => rgba(props.theme.colors.text.purple, 0.75)};
  }

  .slice-waitingMs {
    background-color: ${(props) => props.theme.primary.solid};
  }

  .slice-receivingMs {
    background-color: ${(props) => rgba(props.theme.colors.text.green, 0.75)};
  }

  .phases-legend {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.25rem 0.75rem;

    li {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.subtext1};
    }
  }

  .phases-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex-shrink: 0;
    border-radius: 2px;
  }

  .phases-legend-label {
    flex-grow: 1;
    min-width: 0;
  }

  .phases-legend-value {
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.text};
  }

  .phases-note {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    font-size: ${(props) => props.theme.font.size.xs};
    line-height: 1.5;
    color: ${(props) => props.theme.colors.text.warning};

    svg {
      margin-top: 0.15rem;
    }
  }
`;

export default Wrapper;
