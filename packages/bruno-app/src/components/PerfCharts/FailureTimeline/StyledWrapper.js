import styled from 'styled-components';

const Wrapper = styled.div`
  .failure-timeline-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .failure-timeline-total {
    font-size: ${(props) => props.theme.font.size.xs};
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.colors.text.danger};
  }

  .failure-timeline-canvas {
    height: 160px;
  }
`;

export default Wrapper;
