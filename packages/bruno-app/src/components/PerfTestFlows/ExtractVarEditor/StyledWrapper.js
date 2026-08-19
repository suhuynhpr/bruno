import styled from 'styled-components';

// The editor serves both a flow's steps and the setup phase, which are separate styled subtrees, so
// its own classes travel with it rather than being declared by whichever parent renders it.
//
// `.step-affordance` is deliberately not here: revealing a control on row hover is the row's
// behaviour, and each owner declares it for its own rows.
const Wrapper = styled.div`
  .extract-var-input {
    font-size: ${(props) => props.theme.font.size.xs};
    padding: 0.2rem 0.4rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.text};
  }

  .extract-var-chip {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.primary.text};
  }

  .remove-icon-button {
    /* The glyph is 12px; padding with a cancelling margin grows the hit box without shifting layout. */
    box-sizing: content-box;
    flex-shrink: 0;
    padding: 0.3rem;
    margin: -0.3rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;

    &.ml-auto {
      margin-left: auto;
    }

    &:hover {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }
`;

export default Wrapper;
