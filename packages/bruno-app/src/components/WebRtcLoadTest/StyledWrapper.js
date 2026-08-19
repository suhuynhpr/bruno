import styled from 'styled-components';

const Wrapper = styled.div`
  .perf-config-input {
    width: 100%;
    padding: 0.35rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.colors.text.text};

    &:focus {
      outline: none;
      border-color: ${(props) => props.theme.input.focusBorder};
    }
  }

  .perf-config-label {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .perf-status-running {
    color: ${(props) => props.theme.colors.text.green};
  }

  .perf-status-error {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .perf-status-muted {
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .webrtc-scope-note {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .call-result-row {
    font-size: ${(props) => props.theme.font.size.sm};
    padding: 0.3rem 0.5rem;
    border-bottom: 1px solid ${(props) => props.theme.background.surface1};
  }

  .call-status-connected {
    color: ${(props) => props.theme.colors.text.green};
  }

  .call-status-failed,
  .call-status-timeout {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .call-status-cancelled {
    color: ${(props) => props.theme.colors.text.subtext0};
  }
`;

export default Wrapper;
