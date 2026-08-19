import styled from 'styled-components';

const Wrapper = styled.div`
  .report-toggle {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;
  }

  .report-hint {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* The button is the widest thing in this block; left to stretch it would pull the column wider than
     the forms beside it. */
  button {
    align-self: flex-start;
  }
`;

export default Wrapper;
