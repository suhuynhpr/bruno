import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.4rem;

  .sample-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
  }

  .sample-method {
    font-weight: 700;
    color: ${(props) => props.theme.colors.text.yellow};
  }

  .sample-url {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${(props) => props.theme.colors.text.subtext1};
  }

  .sample-status {
    font-variant-numeric: tabular-nums;
    font-weight: 700;

    &.is-ok {
      color: ${(props) => props.theme.colors.text.green};
    }

    &.is-warn {
      color: ${(props) => props.theme.colors.text.yellow};
    }

    &.is-error {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }

  .sample-warning {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin-top: 0.5rem;
    padding: 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
    border-radius: ${(props) => props.theme.border.radius.sm};
    color: ${(props) => props.theme.colors.text.yellow};
    background-color: ${(props) => rgba(props.theme.colors.text.yellow, 0.1)};

    code {
      font-family: monospace;
    }
  }

  .sample-fix {
    color: ${(props) => props.theme.primary.text};
    text-decoration: underline;
    white-space: nowrap;
  }

  .sample-heading {
    margin-top: 0.5rem;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .sample-body {
    /* Capped rather than left to grow: a 4 KB body would otherwise push the note below it off-screen and
       make the modal the only scrollable thing on the page. */
    max-height: 16rem;
    overflow: auto;
    margin: 0;
    padding: 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
    white-space: pre-wrap;
    word-break: break-word;
    border-radius: ${(props) => props.theme.border.radius.sm};
    border: 1px solid ${(props) => props.theme.border.border1};
    background-color: ${(props) => props.theme.background.surface0};
    color: ${(props) => props.theme.colors.text.subtext1};
  }

  .sample-headers {
    max-height: 9rem;
  }

  .sample-empty,
  .sample-note {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .sample-note {
    margin-top: 0.75rem;
  }
`;

export default Wrapper;
