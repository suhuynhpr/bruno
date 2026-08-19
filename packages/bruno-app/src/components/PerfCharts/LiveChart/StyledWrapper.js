import styled from 'styled-components';

const Wrapper = styled.div`
  padding: 0.625rem 0.75rem;
  border-radius: ${(props) => props.theme.border.radius.md};
  background-color: ${(props) => props.theme.background.surface0};
  border: 1px solid ${(props) => props.theme.border.border1};

  .live-chart-title {
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .live-chart-value {
    font-variant-numeric: tabular-nums;
    font-size: ${(props) => props.theme.font.size.lg};
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .live-chart-canvas {
    width: 100%;
    height: 90px;
  }
`;

export default Wrapper;
