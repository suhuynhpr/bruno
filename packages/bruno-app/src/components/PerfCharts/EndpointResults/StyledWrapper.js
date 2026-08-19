import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  overflow-x: auto;
  border-radius: ${(props) => props.theme.border.radius.md};
  border: 1px solid ${(props) => props.theme.border.border1};
  background-color: ${(props) => props.theme.background.surface0};

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: ${(props) => props.theme.font.size.xs};
  }

  th {
    padding: 0.4rem 0.625rem;
    text-align: left;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    white-space: nowrap;
    color: ${(props) => props.theme.colors.text.subtext0};
    border-bottom: 1px solid ${(props) => props.theme.border.border1};
  }

  td {
    padding: 0.35rem 0.625rem;
    color: ${(props) => props.theme.colors.text.subtext1};
    border-bottom: 1px solid ${(props) => props.theme.border.border0};
  }

  tr:last-child td {
    border-bottom: none;
  }

  .numeric {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  /* Carries the unit once per column instead of once per cell. */
  th .unit {
    margin-left: 0.25rem;
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    opacity: 0.7;
  }

  /* Nine columns now, and the endpoint name is the one that can grow without bound — it yields first
     rather than pushing the readings off the edge. */
  .endpoint-name {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    max-width: 14rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${(props) => props.theme.text};
  }

  /* The whole row is tinted rather than just the offending cell: the reader is scanning for which
     endpoint failed, not which of its two numbers did. */
  .is-breached {
    background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.07)};

    .endpoint-name {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }

  .is-over {
    font-weight: 700;
    color: ${(props) => props.theme.colors.text.danger};
  }

  .endpoint-sample-open {
    /* Padding with a cancelling margin: a usable hit box without adding row height. */
    padding: 0.3rem 0.4rem;
    margin: -0.3rem -0.4rem;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.primary.text};
    white-space: nowrap;

    &:hover {
      text-decoration: underline;
    }
  }

  .endpoint-limit {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .endpoint-unbounded {
    color: ${(props) => props.theme.colors.text.subtext0};
  }
`;

export default Wrapper;
