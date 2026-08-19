import styled from 'styled-components';

const Wrapper = styled.div`
  padding: 0.625rem 0.75rem;
  border-radius: ${(props) => props.theme.border.radius.md};
  background-color: ${(props) => props.theme.background.surface0};
  border: 1px solid ${(props) => props.theme.border.border1};

  .histogram-title {
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .histogram-hint {
    font-size: ${(props) => props.theme.font.size.xs};
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .histogram-canvas {
    width: 100%;
    height: 120px;
  }
`;

export default Wrapper;
