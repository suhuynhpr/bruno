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

  .assertion-endpoint {
    max-width: 12rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .assertion-name {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    color: ${(props) => props.theme.text};
  }

  /* Tinted per row rather than per cell: the reader is scanning for which assertion broke, not which
     of its counts did. */
  .is-failed {
    background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.07)};

    .assertion-name {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }

  .is-over {
    font-weight: 700;
    color: ${(props) => props.theme.colors.text.danger};
  }

  /* The count is the affordance, so it carries the underline rather than sitting beside an icon that
     would push the column out of alignment with the ones above it. */
  .failure-open {
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;

    &:hover {
      text-decoration-thickness: 2px;
    }
  }
`;

export default Wrapper;
