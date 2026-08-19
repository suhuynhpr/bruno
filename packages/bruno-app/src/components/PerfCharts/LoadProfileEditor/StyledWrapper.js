import styled from 'styled-components';

const Wrapper = styled.div`
  .load-profile-label {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .load-profile-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .load-profile-input,
  .load-profile-select {
    padding: 0.35rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.colors.text.text};
  }

  .load-profile-input {
    width: 7rem;
  }

  .load-profile-hint {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .load-profile-stage-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
`;

export default Wrapper;
