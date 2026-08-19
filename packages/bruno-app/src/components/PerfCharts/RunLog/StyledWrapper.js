import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.375rem;

  .run-log-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .run-log-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .run-log-count {
    padding: 0.05rem 0.35rem;
    font-size: 0.625rem;
    font-variant-numeric: tabular-nums;
    border-radius: 999px;
    background-color: ${(props) => props.theme.background.surface0};
  }

  .run-log-errors {
    padding: 0.05rem 0.35rem;
    font-size: 0.625rem;
    font-variant-numeric: tabular-nums;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.danger};
    background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.12)};
  }

  .run-log-copy {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  /* Bounded and scrollable: a run can emit a line per failed iteration, and an unbounded block
     would push the rest of the panel out of reach. */
  .run-log-body {
    display: flex;
    flex-direction: column;
    max-height: 16rem;
    overflow: auto;
    padding: 0.5rem 0.625rem;
    border-radius: ${(props) => props.theme.border.radius.md};
    background-color: ${(props) => props.theme.background.crust};
    border: 1px solid ${(props) => props.theme.border.border1};
    font-size: ${(props) => props.theme.font.size.xs};
    line-height: 1.5;
    /* Long k6 lines carry the full URL; wrapping keeps them readable without a horizontal scroll
       that hides the start of every line. */
    white-space: pre-wrap;
    word-break: break-word;
  }

  .run-log-line {
    color: ${(props) => props.theme.colors.text.subtext1};

    &.is-warn {
      color: ${(props) => props.theme.colors.text.warning};
    }

    &.is-error {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }
`;

export default Wrapper;
