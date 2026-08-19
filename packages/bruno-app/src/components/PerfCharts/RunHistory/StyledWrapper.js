import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  .run-history-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  table {
    width: 100%;
    font-size: ${(props) => props.theme.font.size.sm};
  }

  th {
    text-align: left;
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.subtext0};
    padding-right: 1rem;
  }

  td {
    padding-right: 1rem;
    color: ${(props) => props.theme.colors.text.text};
    /* Read down the column: run-to-run comparison only works if the digits line up. */
    font-variant-numeric: tabular-nums;
  }

  .run-verdict-passed {
    color: ${(props) => props.theme.colors.text.green};
  }

  .run-verdict-failed,
  .run-verdict-error {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .run-verdict-cancelled {
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .run-delta-worse {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .run-delta-better {
    color: ${(props) => props.theme.colors.text.green};
  }

  .run-context {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
  }

  /* Neither an environment nor a commit is guaranteed — a collection outside a repository records none,
     and records written before provenance was kept have neither. Dimmed rather than hidden, so the gap
     reads as unknown rather than as "the same as the row above". */
  .run-context-unknown {
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .run-commit {
    font-family: monospace;
    font-size: 0.6875rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .run-commit-dirty {
    color: ${(props) => props.theme.colors.text.danger};
    font-weight: 700;
  }

  .run-incomparable {
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: help;
  }

  .run-baseline-note {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* Marked on the row rather than only on its button: the reader needs to see which run the
     percentages beside every other row are measured from. */
  .is-baseline {
    background-color: ${(props) => rgba(props.theme.primary.text, 0.08)};
  }

  .run-view {
    display: inline-flex;
    align-items: center;
    margin-right: 0.35rem;
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .run-pin {
    display: inline-flex;
    align-items: center;
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover:not(:disabled) {
      color: ${(props) => props.theme.text};
    }

    &.is-pinned {
      color: ${(props) => props.theme.primary.text};
    }

    &:disabled {
      opacity: 0.4;
    }
  }

  .run-history-empty {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }
`;

export default Wrapper;
