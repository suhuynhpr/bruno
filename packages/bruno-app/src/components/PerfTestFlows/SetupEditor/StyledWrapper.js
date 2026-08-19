import styled from 'styled-components';

const Wrapper = styled.div`
  border-radius: ${(props) => props.theme.border.radius.md};
  border: 1px solid ${(props) => props.theme.border.border1};
  background-color: ${(props) => props.theme.background.surface0};
  overflow: hidden;

  .setup-empty {
    padding: 0.625rem 0.75rem;
    font-size: ${(props) => props.theme.font.size.xs};
    line-height: 1.5;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .setup-steps {
    display: flex;
    flex-direction: column;
  }

  .step-row {
    font-size: ${(props) => props.theme.font.size.sm};
    padding: 0.3rem 0.625rem;
    border-top: 1px solid ${(props) => props.theme.border.border0};

    &:first-child {
      border-top: none;
    }
  }

  /* Shown at rest rather than revealed on hover, unlike a flow's step rows. This section exists *for*
     the capture, and usually holds a single row — hiding its only control would hide the feature. */
  .step-affordance {
    align-self: flex-start;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover,
    &:focus-visible {
      color: ${(props) => props.theme.primary.text};
    }
  }

  .step-index {
    display: inline-block;
    min-width: 1.25rem;
    font-variant-numeric: tabular-nums;
    font-size: 0.6875rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .step-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${(props) => props.theme.text};
  }

  .step-ws-tag {
    padding: 0.05rem 0.3rem;
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    border-radius: ${(props) => props.theme.border.radius.sm};
    color: ${(props) => props.theme.colors.text.subtext0};
    background-color: ${(props) => props.theme.background.mantle};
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

  .setup-add-select {
    width: 100%;
    padding: 0.35rem 0.625rem;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
    background-color: transparent;
    border: none;
    border-top: 1px solid ${(props) => props.theme.border.border0};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
      background-color: ${(props) => props.theme.background.mantle};
    }
  }
`;

export default Wrapper;
