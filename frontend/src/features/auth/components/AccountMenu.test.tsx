import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Provider } from 'react-redux';
import authReducer, { authActions, initialState } from '@/features/auth/authSlice';
import AccountMenu from './AccountMenu';
import { ACTION_NOTICE_DURATION_MS, NOTICE_DURATION_MS } from './AuthNotice';
function setup(auth = initialState) {
  const store = configureStore({ reducer: { auth: authReducer }, preloadedState: { auth } });
  render(<Provider store={store}><MemoryRouter><AccountMenu /></MemoryRouter></Provider>); return store;
}
test('startup uses a quiet session placeholder then accessible account menu', () => {
  const store = setup(); expect(screen.getByLabelText('Checking your session')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  act(() => { store.dispatch(authActions.restored(undefined)); });
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Create account' }));
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Create your CommerceFlow account');
});
test('logout pending keeps identity until confirmation and exposes loading feedback', () => {
  const store = setup({ ...initialState, initializing: false, isLoggedIn: true,
    currentUser: { id: 'id', fullName: 'Customer', email: 'test@example.com', roles: ['CUSTOMER'] } });
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));
  expect(screen.getByText('Logging out...')).toBeInTheDocument();
  expect(store.getState().auth.isLoggedIn).toBe(true);
  act(() => { store.dispatch(authActions.failed({ message: 'Could not confirm logout.' })); });
  expect(screen.getByRole('alert')).toHaveTextContent('Could not confirm logout');
  expect(store.getState().auth.isLoggedIn).toBe(true);
});

const customer = { id: 'id', fullName: 'Khai Lam', email: 'test@example.com', roles: ['CUSTOMER' as const] };
const signedIn = { ...initialState, initializing: false, isLoggedIn: true, currentUser: customer };
function setupAt(path: string, auth = signedIn) {
  const store = configureStore({ reducer: { auth: authReducer }, preloadedState: { auth } });
  const Where = () => <p data-testid="location">{useLocation().pathname}</p>;
  render(<Provider store={store}><MemoryRouter initialEntries={[path]}>
    <AccountMenu /><Routes><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter></Provider>);
  return store;
}

test('the header shows the signed-in initials and changes back to "Log in" after logging out', () => {
  const store = setupAt('/products');
  expect(screen.getByTestId('account-avatar')).toHaveTextContent('KL');
  expect(screen.getByRole('button', { name: 'Account menu' })).toHaveTextContent('Khai Lam');
  act(() => { store.dispatch(authActions.loggedOut()); });
  expect(screen.queryByTestId('account-avatar')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Account menu' })).toHaveTextContent('Log in');
});

test.each(['/account', '/account/orders/123', '/admin/orders'])('a confirmed log-out on %s returns to the home page', path => {
  const store = setupAt(path);
  expect(screen.getByTestId('location')).toHaveTextContent(path);
  act(() => { store.dispatch(authActions.loggedOut()); });
  expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/);
});

test.each(['/products/linen-shirt', '/cart', '/accounting'])('a log-out on %s keeps the page', path => {
  const store = setupAt(path);
  act(() => { store.dispatch(authActions.loggedOut()); });
  expect(screen.getByTestId('location')).toHaveTextContent(path);
});

test('session expiry on a members-only page does not count as a log-out', () => {
  const store = setupAt('/account');
  act(() => { store.dispatch(authActions.sessionExpired()); });
  expect(screen.getByTestId('location')).toHaveTextContent('/account');
});

test('the log-out confirmation explains what happened and offers to log in again', () => {
  vi.useFakeTimers();
  try {
    const store = setupAt('/');
    act(() => { store.dispatch(authActions.loggedOut()); });
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent("You're logged out.");
    expect(notice).toHaveTextContent('Your cart and orders are saved in your account for next time.');
    act(() => { vi.advanceTimersByTime(NOTICE_DURATION_MS + 500); });
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.mouseEnter(notice.parentElement!);
    act(() => { vi.advanceTimersByTime(ACTION_NOTICE_DURATION_MS * 2); });
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.mouseLeave(notice.parentElement!);
    act(() => { vi.advanceTimersByTime(ACTION_NOTICE_DURATION_MS); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => { store.dispatch(authActions.loggedOut()); });
    fireEvent.click(screen.getByRole('button', { name: 'Log in again' }));
    expect(store.getState().auth).toMatchObject({ dialog: 'login', notice: undefined, noticeAction: undefined });
  } finally { vi.useRealTimers(); }
});
