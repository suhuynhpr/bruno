import styled from 'styled-components';

// Appearance only: the reveal-on-hover behaviour belongs to the step row, which declares it against
// the shared `.step-affordance` class this component's toggle carries.
const Wrapper = styled.div`
  .assertion-chip {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.primary.text};

    &:disabled {
      opacity: 0.5;
    }
  }

  .assertion-unit {
    font-size: 0.625rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .assertion-input,
  .assertion-select {
    font-size: ${(props) => props.theme.font.size.xs};
    padding: 0.2rem 0.4rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.text};
  }

  .assertion-input {
    width: 9rem;
  }

  /* A status code or a millisecond bound is at most four digits — a full-width field beside it reads
     as though more were expected. */
  .assertion-input-narrow {
    width: 4.5rem;
    font-variant-numeric: tabular-nums;
  }
`;

export default Wrapper;
