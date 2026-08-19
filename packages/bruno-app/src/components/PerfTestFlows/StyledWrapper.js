import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  .k6-missing-banner {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.danger};

    a {
      color: ${(props) => props.theme.textLink};
      text-decoration: underline;
    }
  }

  .perf-status-error {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.danger};
  }

  .perf-section {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .perf-section-head {
    display: flex;
    align-items: baseline;
    gap: 0.625rem;
  }

  /* Section headings are the only uppercase type in the panel, which is what lets a reader find the
     boundary between results, flows, and setup without a rule or a box around each one. */
  .perf-section-title {
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .perf-section-note {
    font-size: 0.625rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .perf-allocation {
    padding: 0.05rem 0.4rem;
    font-size: 0.625rem;
    font-variant-numeric: tabular-nums;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.warning};
    background-color: ${(props) => rgba(props.theme.colors.text.warning, 0.12)};

    /* Anything other than a full allocation is a run that will not start, so the neutral state is
       the exception here, not the default. */
    &.is-complete {
      color: ${(props) => props.theme.colors.text.subtext0};
      background-color: ${(props) => props.theme.background.surface0};
    }
  }

  .perf-balance-button {
    align-self: center;
    padding: 0.05rem 0.5rem;
    font-size: 0.625rem;
    border-radius: 999px;
    border: 1px solid ${(props) => props.theme.border.border1};
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover {
      color: ${(props) => props.theme.primary.text};
      border-color: ${(props) => props.theme.primary.solid};
    }
  }

  .perf-view-toggle {
    display: inline-flex;
    align-self: center;
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.sm};
    overflow: hidden;

    &.ml-auto {
      margin-left: auto;
    }

    button {
      padding: 0.15rem 0.5rem;
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.subtext0};
      background-color: transparent;

      &.is-active {
        color: ${(props) => props.theme.primary.text};
        background-color: ${(props) => rgba(props.theme.primary.solid, 0.12)};
      }

      &:hover:not(.is-active) {
        color: ${(props) => props.theme.text};
      }
    }

    button + button {
      border-left: 1px solid ${(props) => props.theme.border.border1};
    }
  }

  .perf-run-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.5rem;
  }

  .perf-setup-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
    gap: 0.75rem;
    align-items: start;
  }
`;

export default Wrapper;
