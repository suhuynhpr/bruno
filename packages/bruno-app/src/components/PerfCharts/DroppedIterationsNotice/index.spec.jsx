import React from 'react';
import { render, screen } from '@testing-library/react';
import DroppedIterationsNotice from './index';

jest.mock('./StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);

describe('DroppedIterationsNotice', () => {
  it('stays out of the way when the run dropped nothing', () => {
    render(<DroppedIterationsNotice droppedIterations={0} />);

    expect(screen.queryByTestId('perf-dropped-iterations')).not.toBeInTheDocument();
  });

  it('stays out of the way before any run has reported a count', () => {
    render(<DroppedIterationsNotice droppedIterations={undefined} />);

    expect(screen.queryByTestId('perf-dropped-iterations')).not.toBeInTheDocument();
  });

  it('names the count so the reader can see how much load went missing', () => {
    render(<DroppedIterationsNotice droppedIterations={1320} />);

    expect(screen.getByTestId('perf-dropped-iterations')).toHaveTextContent('1,320 scheduled iterations');
  });

  it('reads correctly for a single dropped iteration', () => {
    render(<DroppedIterationsNotice droppedIterations={1} />);

    expect(screen.getByTestId('perf-dropped-iterations')).toHaveTextContent('1 scheduled iteration,');
  });
});
