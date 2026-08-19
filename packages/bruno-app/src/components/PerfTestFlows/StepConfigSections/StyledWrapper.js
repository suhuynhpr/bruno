import styled from 'styled-components';

const Wrapper = styled.div`
  .step-config-heading {
    margin-bottom: 0.25rem;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }
`;

export default Wrapper;
