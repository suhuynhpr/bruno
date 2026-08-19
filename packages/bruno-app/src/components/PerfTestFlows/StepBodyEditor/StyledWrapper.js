import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  .step-body-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .step-body-method {
    font-weight: 700;
    letter-spacing: 0.04em;
    color: ${(props) => props.theme.primary.text};
  }

  .step-body-mode {
    padding: 0 0.25rem;
    border-radius: 2px;
    background-color: ${(props) => props.theme.background.mantle};
  }

  /* One line, truncated: the preview is a glance at the payload, not a second editor. */
  .step-body-preview {
    max-width: 32rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: monospace;
    text-align: left;

    &.is-empty {
      font-family: inherit;
      font-style: italic;
    }
  }

  .step-body-label {
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* A dot rather than the word "unsaved": the row is already dense, and the marker only has to say
     that this step's request differs from what is on disk. */
  .step-body-dirty {
    color: ${(props) => props.theme.colors.text.warning};
  }

  .step-body-panel {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    margin-top: 0.375rem;
    padding: 0.5rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.background.mantle};
    border: 1px solid ${(props) => props.theme.border.border1};
  }

  .step-body-url {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* Bounded and scrollable: an unbounded editor inside a flow of a dozen steps makes the panel
     scroll by thousands of pixels. */
  .step-body-editor {
    max-height: 14rem;
    overflow: auto;
    border-radius: ${(props) => props.theme.border.radius.sm};
    border: 1px solid ${(props) => props.theme.border.border0};
  }

  .step-body-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .step-body-hint {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .step-body-save {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
    padding: 0.15rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
    border-radius: ${(props) => props.theme.border.radius.sm};
    color: ${(props) => props.theme.primary.text};
    border: 1px solid ${(props) => rgba(props.theme.primary.solid, 0.4)};

    &:hover:not(:disabled) {
      background-color: ${(props) => rgba(props.theme.primary.solid, 0.12)};
    }

    &:disabled {
      opacity: 0.4;
      cursor: default;
    }
  }
`;

export default Wrapper;
