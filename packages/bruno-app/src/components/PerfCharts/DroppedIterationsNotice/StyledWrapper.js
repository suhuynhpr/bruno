import styled from 'styled-components';
import { rgba } from 'polished';

// Warning rather than error colouring: the run completed, but its numbers describe less load than
// was asked for. Matches Verdict's leading-edge treatment so the two read as one status stack.
const Wrapper = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border-radius: ${(props) => props.theme.border.radius.md};
  font-size: ${(props) => props.theme.font.size.sm};
  line-height: 1.5;
  color: ${(props) => props.theme.colors.text.warning};
  background-color: ${(props) => rgba(props.theme.colors.text.warning, 0.08)};
  border: 1px solid ${(props) => rgba(props.theme.colors.text.warning, 0.35)};
  border-left-width: 3px;

  svg {
    margin-top: 0.15rem;
  }
`;

export default Wrapper;
