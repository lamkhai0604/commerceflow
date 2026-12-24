import { configureStore } from '@reduxjs/toolkit';
import createSagaMiddleware from 'redux-saga';
import { rootReducer } from '@/app/rootReducer';
import { authActions, initialState as authInitial } from '@/features/auth/authSlice';
import commerceApi from '@/features/commerce/commerceApi';
import type { ServerCart } from '@/features/commerce/types';
import { member, mugLine } from '@/test/orderFixtures';
import cartSaga from './cartSaga';
import { cartActions, initialCartState, saveCart, type CartLine } from './cartSlice';

vi.mock('@/features/commerce/commerceApi', () => ({
  default: { clearCsrf: vi.fn(), cart: vi.fn(), addItem: vi.fn(), setQuantity: vi.fn(), removeItem: vi.fn(), merge: vi.fn() },
}));
const api = vi.mocked(commerceApi);
beforeEach(() => vi.resetAllMocks());

const serverCart = (lines: Array<Partial<CartLine> & { quantity: number }>): ServerCart => ({
  currency: 'USD', estimatedTotal: '0.00',
  items: lines.map((l, i) => ({ id: `item-${i}`, productId: l.productId ?? mugLine.productId, slug: mugLine.slug, name: mugLine.name,
    imageUrl: mugLine.image, unitPrice: '18.00', quantity: l.quantity, lineTotal: '0.00', available: true })),
});

function setup(lines: CartLine[] = []) {
  const saga = createSagaMiddleware();
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: { auth: { ...authInitial, initializing: false }, cart: { ...initialCartState, lines } },
    middleware: d => d({ thunk: false }).concat(saga),
  });
  saga.run(cartSaga);
  return store;
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('log-in merges the browser cart into the account cart and tells the customer', async () => {
  api.merge.mockResolvedValueOnce({ cart: serverCart([{ quantity: 10 }]), skippedProductIds: ['gone'] });
  const store = setup([{ ...mugLine, quantity: 4 }, { ...mugLine, productId: 'gone', quantity: 1 }]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(api.merge).toHaveBeenCalledWith([{ productId: mugLine.productId, quantity: 4 }, { productId: 'gone', quantity: 1 }]);
  const { cart } = store.getState();
  expect(cart.server).toBe(true);
  expect(cart.lines).toEqual([expect.objectContaining({ productId: mugLine.productId, quantity: 10, itemId: 'item-0' })]);
  expect(cart.notice?.title).toBe('Your cart was saved to your account');
  expect(cart.notice?.description).toMatch(/1 item from this browser was added.*1 unavailable item was left out/);
});

test('restoring a signed-in session with an empty browser cart just loads the account cart', async () => {
  api.cart.mockResolvedValueOnce(serverCart([{ quantity: 2 }]));
  const store = setup();
  store.dispatch(authActions.restored(member));
  await settle();
  expect(api.merge).not.toHaveBeenCalled();
  expect(store.getState().cart.lines[0].quantity).toBe(2);
  expect(store.getState().cart.notice).toBeUndefined();
});

test('a failed merge keeps the browser cart and says so', async () => {
  api.merge.mockRejectedValueOnce({ status: 500 });
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(store.getState().cart.lines).toEqual([mugLine]);
  expect(store.getState().cart.server).toBeFalsy();
  expect(store.getState().cart.syncError).toMatch(/could not load your saved cart/);
});

test('member cart changes are saved in order; removal and undo use server item IDs', async () => {
  api.cart.mockResolvedValueOnce(serverCart([{ quantity: 2 }]));
  const store = setup();
  store.dispatch(authActions.restored(member));
  await settle();
  api.setQuantity.mockResolvedValueOnce(serverCart([{ quantity: 5 }]));
  api.removeItem.mockResolvedValueOnce(serverCart([]));
  api.addItem.mockResolvedValueOnce(serverCart([{ quantity: 5 }]));
  store.dispatch(cartActions.quantityChanged({ productId: mugLine.productId, quantity: 5 }));
  store.dispatch(cartActions.removed(mugLine.productId));
  store.dispatch(cartActions.undoRemoval());
  await settle(); await settle();
  expect(api.setQuantity).toHaveBeenCalledWith('item-0', 5);
  expect(api.removeItem).toHaveBeenCalledWith('item-0');
  expect(api.addItem).toHaveBeenCalledWith({ productId: mugLine.productId, quantity: 5 });
  expect(store.getState().cart.lines).toEqual([expect.objectContaining({ quantity: 5, itemId: 'item-0' })]);
});

test('a change the server rejects reloads the account cart and shows an error', async () => {
  api.cart.mockResolvedValueOnce(serverCart([{ quantity: 2 }])).mockResolvedValueOnce(serverCart([{ quantity: 2 }]));
  const store = setup();
  store.dispatch(authActions.restored(member));
  await settle();
  api.addItem.mockRejectedValueOnce({ status: 409, code: 'PRODUCT_UNAVAILABLE' });
  store.dispatch(cartActions.added({ line: mugLine, quantity: 1 }));
  expect(store.getState().cart.lines[0].quantity).toBe(3);
  await settle(); await settle();
  expect(store.getState().cart.lines[0].quantity).toBe(2);
  expect(store.getState().cart.syncError).toMatch(/could not save that change/);
});

test('guest cart changes stay in the browser; log-out removes the account cart from the browser', async () => {
  const store = setup();
  store.dispatch(cartActions.added({ line: mugLine, quantity: 1 }));
  await settle();
  expect(api.addItem).not.toHaveBeenCalled();

  api.cart.mockResolvedValueOnce(serverCart([{ quantity: 2 }]));
  api.merge.mockResolvedValueOnce({ cart: serverCart([{ quantity: 3 }]), skippedProductIds: [] });
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  saveCart(store.getState().cart);
  expect(JSON.parse(setItem.mock.calls[0][1])).toEqual({ lines: [] });
  setItem.mockRestore();

  store.dispatch(authActions.sessionEnded());
  await settle();
  expect(store.getState().cart).toMatchObject({ lines: [], server: false });
});

test('after log-in the cart waits for the CSRF refresh to settle before merging', async () => {
  api.merge.mockResolvedValueOnce({ cart: serverCart([{ quantity: 1 }]), skippedProductIds: [] });
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  await settle();
  // No token request may compete with the one the log-in starts, so nothing is sent yet.
  expect(api.clearCsrf).not.toHaveBeenCalled();
  expect(api.merge).not.toHaveBeenCalled();
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(api.merge).toHaveBeenCalledTimes(1);
  expect(store.getState().cart.notice?.title).toBe('Your cart was saved to your account');
});

test('a session that expires before the log-in refresh settles loads no account cart', async () => {
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.sessionExpired());
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(api.merge).not.toHaveBeenCalled();
  expect(api.cart).not.toHaveBeenCalled();
  expect(store.getState().cart.server).toBeFalsy();
  expect(store.getState().cart.notice).toBeUndefined();
});

test('a log-out while the merge is running discards its result', async () => {
  let finish: (value: { cart: ServerCart; skippedProductIds: string[] }) => void = () => {};
  api.merge.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(api.merge).toHaveBeenCalledTimes(1);
  store.dispatch(authActions.sessionEnded());
  finish({ cart: serverCart([{ quantity: 7 }]), skippedProductIds: [] });
  await settle();
  const { cart } = store.getState();
  expect(cart.server).toBeFalsy();
  expect(cart.lines.some(l => l.quantity === 7)).toBe(false);
  expect(cart.notice).toBeUndefined();
});

test('an expiry while the account cart is loading discards the loaded cart and any error', async () => {
  let fail: (reason: unknown) => void = () => {};
  api.cart.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  const store = setup();
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  store.dispatch(authActions.sessionExpired());
  fail({ status: 401 });
  await settle();
  expect(store.getState().cart.server).toBeFalsy();
  expect(store.getState().cart.syncError).toBeUndefined();
});

test('a failed log-in refresh still lets the cart load, and a failed merge keeps the browser cart', async () => {
  api.merge.mockRejectedValueOnce({ status: 403, code: 'CSRF_INVALID' });
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.csrfReady(false));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(api.merge).toHaveBeenCalledTimes(1);
  expect(store.getState().cart.lines).toEqual([mugLine]);
  expect(store.getState().cart.syncError).toMatch(/could not load your saved cart/);
});

test('a second log-in replaces one still waiting for its refresh, so the cart is merged once', async () => {
  api.merge.mockResolvedValueOnce({ cart: serverCart([{ quantity: 1 }]), skippedProductIds: [] });
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(api.merge).toHaveBeenCalledTimes(1);
});

const otherMember = { ...member, id: '2c1b9a3e-6f1d-4c55-9a0e-1f2d3c4b5a69', email: 'sam@example.com' };
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
async function signedInWithServerCart(store: ReturnType<typeof setup>, quantity = 2) {
  api.cart.mockResolvedValueOnce(serverCart([{ quantity }]));
  store.dispatch(authActions.restored(member));
  await settle();
}

test('a slow restore answer does not overwrite the cart of a later log-in to the same account', async () => {
  const slowRestore = deferred<ServerCart>();
  api.cart.mockReturnValueOnce(slowRestore.promise);
  api.cart.mockResolvedValueOnce(serverCart([{ quantity: 3 }]));
  const store = setup();
  store.dispatch(authActions.restored(member));
  await settle();
  store.dispatch(authActions.sessionEnded());
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(store.getState().cart.lines[0].quantity).toBe(3);
  slowRestore.resolve(serverCart([{ quantity: 9 }]));
  await settle();
  expect(store.getState().cart.lines[0].quantity).toBe(3);
});

test('a save that finishes after log-out does not bring the account cart back', async () => {
  const store = setup();
  await signedInWithServerCart(store);
  const save = deferred<ServerCart>();
  api.setQuantity.mockReturnValueOnce(save.promise);
  store.dispatch(cartActions.quantityChanged({ productId: mugLine.productId, quantity: 5 }));
  await settle();
  store.dispatch(authActions.sessionEnded());
  save.resolve(serverCart([{ quantity: 5 }]));
  await settle();
  const { cart } = store.getState();
  expect(cart.server).toBeFalsy();
  expect(cart.lines).toEqual([]);
});

test('a change queued before log-out is not sent after another account logs in', async () => {
  const store = setup();
  await signedInWithServerCart(store);
  const first = deferred<ServerCart>();
  api.setQuantity.mockReturnValueOnce(first.promise);
  store.dispatch(cartActions.quantityChanged({ productId: mugLine.productId, quantity: 4 }));
  store.dispatch(cartActions.quantityChanged({ productId: mugLine.productId, quantity: 6 }));
  await settle();
  expect(api.setQuantity).toHaveBeenCalledTimes(1);
  store.dispatch(authActions.sessionEnded());
  api.cart.mockResolvedValueOnce(serverCart([]));
  store.dispatch(authActions.loginSuccess(otherMember));
  store.dispatch(authActions.securitySettled());
  await settle();
  first.resolve(serverCart([{ quantity: 4 }]));
  await settle(); await settle();
  expect(api.setQuantity).toHaveBeenCalledTimes(1);
  expect(store.getState().cart.lines).toEqual([]);
});

test('a save that fails after log-out reports nothing and does not reload', async () => {
  const store = setup();
  await signedInWithServerCart(store);
  const save = deferred<ServerCart>();
  api.setQuantity.mockReturnValueOnce(save.promise);
  store.dispatch(cartActions.quantityChanged({ productId: mugLine.productId, quantity: 5 }));
  await settle();
  const cartCalls = api.cart.mock.calls.length;
  store.dispatch(authActions.sessionExpired());
  save.reject({ status: 401 });
  await settle();
  expect(store.getState().cart.syncError).toBeUndefined();
  expect(api.cart.mock.calls.length).toBe(cartCalls);
});

test('log-out clears a pending merge notice', async () => {
  api.merge.mockResolvedValueOnce({ cart: serverCart([{ quantity: 1 }]), skippedProductIds: [] });
  const store = setup([mugLine]);
  store.dispatch(authActions.loginSuccess(member));
  store.dispatch(authActions.securitySettled());
  await settle();
  expect(store.getState().cart.notice).toBeDefined();
  store.dispatch(authActions.sessionEnded());
  await settle();
  expect(store.getState().cart.notice).toBeUndefined();
});

test('the account cart ends as soon as the server confirms a log-out, and the later confirmation changes nothing', async () => {
  const store = setup();
  await signedInWithServerCart(store);
  const save = deferred<ServerCart>();
  api.setQuantity.mockReturnValueOnce(save.promise);
  store.dispatch(cartActions.quantityChanged({ productId: mugLine.productId, quantity: 5 }));
  await settle();
  const clearedBefore = api.clearCsrf.mock.calls.length;
  store.dispatch(authActions.sessionEnded());
  await settle();
  expect(api.clearCsrf).toHaveBeenCalledTimes(clearedBefore + 1);
  expect(store.getState().cart).toMatchObject({ lines: [], server: false });
  save.resolve(serverCart([{ quantity: 5 }]));
  await settle();
  expect(store.getState().cart).toMatchObject({ lines: [], server: false });
  // A change made while "Logging out..." is still shown stays in this browser and is never sent to the account.
  const { quantity: _q, ...line } = mugLine; void _q;
  store.dispatch(cartActions.added({ line, quantity: 1 }));
  await settle();
  expect(api.addItem).not.toHaveBeenCalled();
  store.dispatch(authActions.loggedOut());
  await settle();
  expect(store.getState().cart.lines).toEqual([expect.objectContaining({ productId: mugLine.productId, quantity: 1 })]);
  expect(store.getState().cart.server).toBe(false);
});
