import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  border: 1px solid ${(props) => props.theme.border.border1};
  border-radius: ${(props) => props.theme.border.radius.md};
  background-color: ${(props) => props.theme.background.surface0};
  overflow: hidden;

  .flow-editor-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.625rem;
  }

  .flow-collapse-toggle {
    display: inline-flex;
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .flow-step-count {
    flex-shrink: 0;
    padding: 0.05rem 0.35rem;
    font-size: 0.625rem;
    font-variant-numeric: tabular-nums;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.subtext0};
    background-color: ${(props) => props.theme.background.mantle};
  }

  .flow-name-input {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    font-size: ${(props) => props.theme.font.size.sm};
    padding: 0.25rem 0.4rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: transparent;
    /* Transparent until focused: the name reads as a heading, not as a form field, but is still
       obviously editable once the cursor lands on it. */
    border: 1px solid transparent;
    color: ${(props) => props.theme.text};

    &:hover:not(:disabled) {
      border-color: ${(props) => props.theme.border.border1};
    }

    &:focus {
      outline: none;
      border-color: ${(props) => props.theme.input.focusBorder};
    }
  }

  .flow-weight-input {
    width: 3.25rem;
    padding: 0.25rem 0.4rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.text};
  }

  .flow-weight-suffix {
    font-size: 0.6875rem;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* Traffic share as a proportion, so the split across flows is legible without reading four
     numbers and adding them up. */
  .flow-weight-bar {
    height: 2px;
    background-color: ${(props) => props.theme.border.border0};
  }

  .flow-weight-bar-fill {
    height: 100%;
    background-color: ${(props) => props.theme.primary.solid};
    transition: width 120ms ease-out;
  }

  /* The steps read as a pipeline: each step is a discrete node card, and a short connector line
     between cards says "then" — the sequence is the information, so it gets drawn. */
  .flow-steps {
    display: flex;
    flex-direction: column;
    padding: 0.625rem;
    border-top: 1px solid ${(props) => props.theme.border.border0};
  }

  .step-node {
    position: relative;
    font-size: ${(props) => props.theme.font.size.sm};
    padding: 0.4rem 0.625rem 0.5rem;
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.md};
    background-color: ${(props) => props.theme.background.base};
  }

  .step-node + .step-node {
    margin-top: 0.875rem;

    &::before {
      content: '';
      position: absolute;
      top: calc(-0.875rem - 1px);
      left: 1.25rem;
      width: 1px;
      height: 0.875rem;
      background-color: ${(props) => props.theme.border.border1};
    }
  }

  /* What a node carries, visible while it is closed — the n8n idea: state on the node, editing in
     the panel. */
  .step-badge {
    flex-shrink: 0;
    padding: 0.05rem 0.4rem;
    font-size: 0.625rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.subtext0};
    background-color: ${(props) => props.theme.background.mantle};
  }

  .step-configure {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
    padding: 0.15rem 0.4rem;
    font-size: ${(props) => props.theme.font.size.xs};
    border-radius: ${(props) => props.theme.border.radius.sm};
    border: 1px solid transparent;
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover,
    &[aria-expanded='true'] {
      color: ${(props) => props.theme.primary.text};
      border-color: ${(props) => props.theme.border.border1};
    }
  }

  .step-config {
    margin-top: 0.375rem;
    padding-top: 0.5rem;
    border-top: 1px dashed ${(props) => props.theme.border.border1};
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
    padding: 0 0.25rem;
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    border-radius: 2px;
    color: ${(props) => props.theme.primary.text};
    background-color: ${(props) => rgba(props.theme.primary.solid, 0.16)};
  }

  .step-add-select {
    width: 100%;
    font-size: ${(props) => props.theme.font.size.sm};
    padding: 0.45rem 0.625rem;
    border: none;
    border-top: 1px solid ${(props) => props.theme.border.border0};
    background-color: transparent;
    color: ${(props) => props.theme.colors.text.subtext0};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
      background-color: ${(props) => props.theme.background.mantle};
    }
  }

  .step-affordance {
    align-self: flex-start;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};

    &:hover,
    &:focus-visible {
      color: ${(props) => props.theme.primary.text};
    }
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
`;

export default Wrapper;
