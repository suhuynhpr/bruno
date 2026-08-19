import styled from 'styled-components';

const Wrapper = styled.div`
  table {
    width: 100%;
    border-collapse: collapse;
  }

  td {
    padding: 0.5rem 0.75rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-bottom: 1px solid ${(props) => props.theme.background.surface1};
  }

  td.label {
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  td.value {
    font-weight: 600;
    text-align: right;
    /* These update every second while a run streams — proportional digits make the column wobble. */
    font-variant-numeric: tabular-nums;
  }

  .status-error {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .status-ok {
    color: ${(props) => props.theme.colors.text.green};
  }
`;

export default Wrapper;
