import styled from 'styled-components';

const Wrapper = styled.div`
  .capacity-curve-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .capacity-curve-note {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .capacity-curve-canvas {
    height: 200px;
  }
`;

export default Wrapper;
