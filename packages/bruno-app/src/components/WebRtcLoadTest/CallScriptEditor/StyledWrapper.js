import styled from 'styled-components';

const Wrapper = styled.div`
  .call-script-editor-container {
    height: 240px;
    border: 1px solid ${(props) => props.theme.background.surface1};
    border-radius: ${(props) => props.theme.border.radius.base};
  }

  .call-script-file-input {
    width: 100%;
    padding: 0.35rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.colors.text.text};
  }

  .call-script-file-label {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .call-script-import-hint {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .call-script-import-error {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.danger};
  }
`;

export default Wrapper;
