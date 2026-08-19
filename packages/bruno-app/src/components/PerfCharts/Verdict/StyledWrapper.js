import styled from 'styled-components';
import { rgba } from 'polished';

// A full-width bar rather than a chip: the verdict is the one line worth finding without looking,
// and it carries a sentence of detail that a chip cannot hold.
const Wrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 0.75rem;
  border-radius: ${(props) => props.theme.border.radius.md};
  color: ${(props) => (props.$passed ? props.theme.colors.text.green : props.theme.colors.text.danger)};
  background-color: ${(props) => rgba(props.$passed ? props.theme.colors.text.green : props.theme.colors.text.danger, 0.08)};
  /* Colour alone must not be the signal — the leading edge gives the state a second, non-colour cue. */
  border: 1px solid ${(props) => rgba(props.$passed ? props.theme.colors.text.green : props.theme.colors.text.danger, 0.35)};
  border-left-width: 3px;

  .verdict-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    flex-shrink: 0;
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .verdict-detail {
    font-size: ${(props) => props.theme.font.size.sm};
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.colors.text.subtext1};
  }
`;

export default Wrapper;
