import '@testing-library/jest-dom';
import os from 'os';
import path from 'path';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import toast from 'react-hot-toast';
import NewToolItem from './index';

const mockNewToolItem = jest.fn();

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  newToolItem: (params) => (dispatch) => mockNewToolItem(params)
}));

jest.mock('react-hot-toast', () => ({
  success: jest.fn(),
  error: jest.fn()
}));

jest.mock('components/Portal', () => ({
  __esModule: true,
  default: ({ children }) => <div data-testid="portal-root">{children}</div>
}));

jest.mock('components/Modal', () => ({
  __esModule: true,
  default: (props) => (
    <div data-testid="mock-modal">
      <div data-testid="modal-title">{props.title}</div>
      {props.children}
      <button
        data-testid="new-tool-item-submit-btn"
        disabled={props.confirmDisabled}
        onClick={props.handleConfirm}
      >
        {props.confirmText}
      </button>
      <button data-testid="new-tool-item-cancel-btn" onClick={props.handleCancel}>
        cancel
      </button>
    </div>
  )
}));

const buildCollection = (overrides = {}) => ({
  uid: 'collection-1',
  name: 'Bruno-Testbench',
  pathname: path.join(os.tmpdir(), 'bruno-testbench'),
  format: 'bru',
  items: [],
  ...overrides
});

const renderNewToolItem = ({ itemType = 'perf-test-flow', collection = buildCollection(), item, onClose = jest.fn() } = {}) => {
  const collections = collection ? [collection] : [];
  const slice = createSlice({ name: 'collections', initialState: { collections }, reducers: {} });
  const store = configureStore({ reducer: { collections: slice.reducer } });
  const utils = render(
    <Provider store={store}>
      <NewToolItem itemType={itemType} collectionUid="collection-1" item={item} onClose={onClose} />
    </Provider>
  );
  return { ...utils, onClose, store };
};

const typeName = (value) => {
  fireEvent.change(screen.getByTestId('new-tool-item-name-input'), { target: { value } });
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('NewToolItem', () => {
  it('renders the modal titled after the item type', () => {
    renderNewToolItem({ itemType: 'webrtc-call-test' });
    expect(screen.getByTestId('modal-title')).toHaveTextContent('New WebRTC Call Test');
  });

  it('dispatches newToolItem with the trimmed name and shows a success toast', async () => {
    mockNewToolItem.mockResolvedValue();
    const { onClose } = renderNewToolItem({ itemType: 'perf-test-flow' });

    typeName('  Checkout Flow  ');
    fireEvent.click(screen.getByTestId('new-tool-item-submit-btn'));

    await waitFor(() => expect(mockNewToolItem).toHaveBeenCalledTimes(1));
    expect(mockNewToolItem).toHaveBeenCalledWith({
      itemType: 'perf-test-flow',
      name: 'Checkout Flow',
      collectionUid: 'collection-1',
      itemUid: null
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Perf Test Flow created'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('passes the parent folder uid when opened from a folder', async () => {
    mockNewToolItem.mockResolvedValue();
    renderNewToolItem({ itemType: 'webrtc-call-test', item: { uid: 'folder-1', type: 'folder', name: 'sub' } });

    typeName('Support Line');
    fireEvent.click(screen.getByTestId('new-tool-item-submit-btn'));

    await waitFor(() => expect(mockNewToolItem).toHaveBeenCalledWith({
      itemType: 'webrtc-call-test',
      name: 'Support Line',
      collectionUid: 'collection-1',
      itemUid: 'folder-1'
    }));
  });

  it('shows the thunk error message on failure and does not close the modal', async () => {
    mockNewToolItem.mockRejectedValue(new Error('path: already exists'));
    const { onClose } = renderNewToolItem();

    typeName('Dupe');
    fireEvent.click(screen.getByTestId('new-tool-item-submit-btn'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('path: already exists'));
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not dispatch on a blank name', async () => {
    renderNewToolItem();

    typeName('   ');
    fireEvent.click(screen.getByTestId('new-tool-item-submit-btn'));

    await act(async () => {});
    expect(mockNewToolItem).not.toHaveBeenCalled();
  });

  it('ignores a second confirm click fired in the same tick as the first', async () => {
    let resolveDispatch;
    mockNewToolItem.mockReturnValue(new Promise((resolve) => { resolveDispatch = resolve; }));
    renderNewToolItem();

    typeName('My Flow');
    const submitBtn = screen.getByTestId('new-tool-item-submit-btn');

    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => expect(mockNewToolItem).toHaveBeenCalledTimes(1));
    await act(async () => { resolveDispatch(); });
  });

  it('closes the modal when cancel is pressed', () => {
    const { onClose } = renderNewToolItem();
    fireEvent.click(screen.getByTestId('new-tool-item-cancel-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
