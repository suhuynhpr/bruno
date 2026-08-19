import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  font-size: ${(props) => props.theme.font.size.sm};

  table {
    width: 100%;
    border-collapse: collapse;

    th,
    td {
      padding: 0.3rem 0.5rem;
      text-align: left;
      border: 1px solid ${(props) => props.theme.border.border0};
    }

    th {
      font-weight: 600;
      color: ${(props) => props.theme.colors.text.subtext0};
      background-color: ${(props) => props.theme.background.mantle};
    }
  }

  .is-breach {
    color: ${(props) => props.theme.colors.text.danger};
    font-weight: 600;
  }

  .is-breach-row td {
    background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.06)};
  }

  .run-detail-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .run-detail-facts {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .run-detail-verdict {
    padding: 0.05rem 0.5rem;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    border-radius: 999px;

    &.is-passed {
      color: ${(props) => props.theme.colors.text.green};
      background-color: ${(props) => rgba(props.theme.colors.text.green, 0.12)};
    }

    &.is-failed,
    &.is-error {
      color: ${(props) => props.theme.colors.text.danger};
      background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.12)};
    }

    &.is-cancelled {
      color: ${(props) => props.theme.colors.text.subtext0};
      background-color: ${(props) => props.theme.background.mantle};
    }
  }

  .run-detail-context {
    color: ${(props) => props.theme.colors.text.subtext0};
    font-size: ${(props) => props.theme.font.size.xs};
  }

  .run-detail-error {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .run-detail-heading {
    margin-bottom: 0.375rem;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .run-detail-limit {
    color: ${(props) => props.theme.colors.text.subtext0};
    font-weight: 400;
  }

  .run-detail-phases {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .run-detail-phase {
    display: grid;
    grid-template-columns: 6rem 1fr 8rem;
    align-items: center;
    gap: 0.5rem;
  }

  .run-detail-phase-label {
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .run-detail-phase-bar {
    height: 6px;
    border-radius: 999px;
    background-color: ${(props) => props.theme.background.mantle};
    overflow: hidden;
  }

  .run-detail-phase-fill {
    height: 100%;
    border-radius: 999px;
    background-color: ${(props) => props.theme.primary.solid};
  }

  .run-detail-phase-value {
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .run-detail-failures {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .run-detail-failure-count {
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.danger};
  }

  .run-detail-note {
    color: ${(props) => props.theme.colors.text.subtext0};
    font-size: ${(props) => props.theme.font.size.xs};
  }
`;

export default Wrapper;
