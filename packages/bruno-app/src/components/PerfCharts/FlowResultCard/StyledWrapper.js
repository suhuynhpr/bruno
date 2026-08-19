import styled from 'styled-components';

const Wrapper = styled.section`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;

  .flow-result-header {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    /* A hairline under the name groups the strip below it to this flow without drawing a second
       box around tiles that already have their own borders. */
    padding-bottom: 0.25rem;
    border-bottom: 1px solid ${(props) => props.theme.border.border0};
  }

  .flow-result-name {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .flow-result-weight {
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .flow-result-tiles {
    display: grid;
    /* auto-fit against a fixed minimum keeps tile width stable as the panel resizes, instead of
       seven tiles squeezing until the numbers clip. */
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: 0.5rem;
  }
`;

export default Wrapper;
