import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.header`
  display: flex;
  align-items: flex-end;
  gap: 1rem;
  /* Stays reachable while reading results further down the panel — Run and Stop are the two
     controls a reader wants without scrolling back up. */
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 0.75rem 1rem;
  background-color: ${(props) => props.theme.background.base};
  border-bottom: 1px solid ${(props) => props.theme.border.border1};

  .commandbar-fields {
    display: flex;
    gap: 0.5rem;
  }

  .commandbar-field {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .commandbar-field-label {
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* The unit sits inside the field frame so the number and its unit read as one value instead of
     the unit hiding in a label the reader has to look back up to. */
  .commandbar-field-control {
    display: flex;
    align-items: baseline;
    gap: 0.15rem;
    padding: 0.3rem 0.5rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.background.surface0};
    border: 1px solid ${(props) => props.theme.border.border1};

    &:focus-within {
      border-color: ${(props) => props.theme.input.focusBorder};
    }

    input {
      width: 3.5rem;
      background: transparent;
      border: none;
      font-variant-numeric: tabular-nums;
      font-size: ${(props) => props.theme.font.size.md};
      font-weight: 600;
      color: ${(props) => props.theme.text};

      &:focus {
        outline: none;
      }

      /* The spinner buttons steal width from a field this narrow and are redundant next to a
         keyboard-driven number. */
      &::-webkit-inner-spin-button,
      &::-webkit-outer-spin-button {
        appearance: none;
        margin: 0;
      }
    }
  }

  .commandbar-field-unit {
    font-size: 0.6875rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .commandbar-actions {
    display: flex;
    gap: 0.5rem;
  }

  .commandbar-status {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    margin-left: auto;
    text-align: right;
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .commandbar-run-state {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: ${(props) => props.theme.colors.text.subtext0};

    &.is-live {
      color: ${(props) => props.theme.primary.text};
    }
  }

  .commandbar-pulse {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: ${(props) => props.theme.primary.solid};
    box-shadow: 0 0 0 0 ${(props) => rgba(props.theme.primary.solid, 0.6)};
    animation: commandbar-pulse 1.4s ease-out infinite;
  }

  /* Motion is the only cue that a run is still streaming rather than stalled, so it is kept to a
     single 6px dot and stopped entirely for readers who ask for reduced motion. */
  @keyframes commandbar-pulse {
    70% {
      box-shadow: 0 0 0 6px ${(props) => rgba(props.theme.primary.solid, 0)};
    }
    100% {
      box-shadow: 0 0 0 0 ${(props) => rgba(props.theme.primary.solid, 0)};
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .commandbar-pulse {
      animation: none;
    }
  }

  .commandbar-note {
    color: ${(props) => props.theme.colors.text.green};

    &.is-error {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }
`;

export default Wrapper;
