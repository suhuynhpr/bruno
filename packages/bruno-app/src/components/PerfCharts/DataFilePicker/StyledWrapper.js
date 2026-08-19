import styled from 'styled-components';

const Wrapper = styled.div`
  .data-file-label {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .data-file-input {
    width: 100%;
    padding: 0.35rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.colors.text.text};
  }

  .data-file-mode {
    padding: 0.35rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.colors.text.text};
  }

  .data-file-hint {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .data-file-error {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.danger};
  }

  .data-file-column {
    font-family: monospace;
    font-size: ${(props) => props.theme.font.size.xs};
    padding: 0.1rem 0.35rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.background.surface1};
    color: ${(props) => props.theme.colors.text.text};
  }
`;

export default Wrapper;
