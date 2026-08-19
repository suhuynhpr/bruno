import styled from 'styled-components';
import { rgba } from 'polished';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.4rem;

  .failure-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .failure-tab {
    padding: 0.15rem 0.45rem;
    font-size: ${(props) => props.theme.font.size.xs};
    font-variant-numeric: tabular-nums;
    border-radius: ${(props) => props.theme.border.radius.sm};
    border: 1px solid ${(props) => props.theme.border.border1};
    color: ${(props) => props.theme.colors.text.subtext0};

    &.is-active {
      color: ${(props) => props.theme.primary.text};
      border-color: ${(props) => rgba(props.theme.primary.solid, 0.5)};
      background-color: ${(props) => rgba(props.theme.primary.solid, 0.1)};
    }
  }

  .failure-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
  }

  .failure-method {
    font-weight: 700;
    letter-spacing: 0.04em;
    color: ${(props) => props.theme.colors.text.yellow};
  }

  .failure-url {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${(props) => props.theme.colors.text.subtext1};
  }

  .failure-status {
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

  .failure-checks {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.3rem;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .failure-check-chip {
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    color: ${(props) => props.theme.colors.text.danger};
    background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.12)};
  }

  .failure-error {
    padding: 0.4rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
    border-radius: ${(props) => props.theme.border.radius.sm};
    color: ${(props) => props.theme.colors.text.danger};
    background-color: ${(props) => rgba(props.theme.colors.text.danger, 0.1)};
  }

  .failure-heading {
    margin-top: 0.5rem;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  /* The response body comes first and gets the most room: it is the reason the modal exists. Capped so a
     4 KB payload cannot push the rest of the modal off-screen. */
  .failure-body {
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

  .failure-headers {
    max-height: 9rem;
  }

  .failure-empty,
  .failure-note {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .failure-note {
    margin-top: 0.75rem;
  }
`;

export default Wrapper;
