import styled from 'styled-components';

// Appearance only: the reveal-on-hover behaviour belongs to the step row, which declares it against
// the shared `.step-affordance` class this component's toggle carries.
const Wrapper = styled.div`
  .step-threshold-chip {
    font-size: ${(props) => props.theme.font.size.xs};
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.primary.text};
  }

  .step-threshold-field {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    font-size: 0.625rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .step-threshold-input {
    width: 6rem;
    font-size: ${(props) => props.theme.font.size.xs};
    font-variant-numeric: tabular-nums;
    padding: 0.2rem 0.4rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.text};
  }
`;

export default Wrapper;
