import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding: 0.5rem 0.625rem;
  border-radius: ${(props) => props.theme.border.radius.md};
  background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.06)};
  border: 1px solid ${(props) => rgba(props.theme.colors.text.danger, 0.25)};

  .failure-reason-head {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .failure-count {
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    color: ${(props) => props.theme.colors.text.danger};
  }

  .failure-label {
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .failure-code {
    font-size: 0.625rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .failure-endpoints {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    /* Indented under its reason so a run with several reasons stays readable without a box each. */
    margin: 0.15rem 0 0 0.9rem;

    li {
      display: flex;
      align-items: baseline;
      gap: 0.4rem;
      min-width: 0;
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.subtext0};
    }
  }

  .failure-endpoint-count {
    min-width: 2ch;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .failure-endpoint-method {
    font-weight: 700;
    letter-spacing: 0.03em;
  }

  .failure-endpoint-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export default Wrapper;
