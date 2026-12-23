import axios, { type AxiosInstance } from 'axios';
import { createApiClient } from './apiClient';

const ok = <T>(data: T, status = 200) => ({ data, status, statusText: '', headers: {}, config: {} as never });
const csrfOk = (token: string) => ok({ headerName: 'X-CSRF-TOKEN', token });
const csrfRejected = () =>
  new axios.AxiosError('forbidden', 'ERR_BAD_REQUEST', undefined, undefined,
    { status: 403, data: { code: 'CSRF_INVALID' }, statusText: '', headers: {}, config: {} as never });
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function fakeHttp() {
  const http = { get: vi.fn(), request: vi.fn() };
  return { http, client: createApiClient(http as unknown as AxiosInstance) };
}
const tokenSent = (call: unknown[]) => (call[0] as { headers: Record<string, string> }).headers['X-CSRF-TOKEN'];

test('a write rejected for CSRF in the same session is sent once more with a fresh token', async () => {
  const { http, client } = fakeHttp();
  http.get.mockResolvedValueOnce(csrfOk('first')).mockResolvedValueOnce(csrfOk('second'));
  http.request.mockRejectedValueOnce(csrfRejected()).mockResolvedValueOnce(ok({ saved: true }));
  await expect(client.write({ method: 'POST', url: '/cart/items', data: {} })).resolves.toEqual({ data: { saved: true }, replayed: false });
  expect(http.request).toHaveBeenCalledTimes(2);
  expect(tokenSent(http.request.mock.calls[1])).toBe('second');
});

test('a write whose token arrives after a session change is not sent, and the old token is not kept', async () => {
  const { http, client } = fakeHttp();
  const slowToken = deferred<ReturnType<typeof csrfOk>>();
  http.get.mockReturnValueOnce(slowToken.promise).mockResolvedValueOnce(csrfOk('session-b'));
  const write = client.write({ method: 'POST', url: '/cart/items', data: { productId: 'from-a' } });
  client.clearCsrf(); // log-out of A, log-in of B
  slowToken.resolve(csrfOk('session-a-or-b'));
  await expect(write).rejects.toEqual({ code: 'SESSION_CHANGED' });
  expect(http.request).not.toHaveBeenCalled();
  // The next write in the new session fetches its own token.
  http.request.mockResolvedValueOnce(ok({ saved: true }));
  await client.write({ method: 'POST', url: '/cart/items', data: { productId: 'from-b' } });
  expect(tokenSent(http.request.mock.calls[0])).toBe('session-b');
});

test('a CSRF rejection that arrives after a session change is not retried with the new token', async () => {
  const { http, client } = fakeHttp();
  http.get.mockResolvedValueOnce(csrfOk('session-a'));
  const sent = deferred<never>();
  http.request.mockReturnValueOnce(sent.promise);
  const write = client.write({ method: 'POST', url: '/cart/merge', data: { items: [] } });
  await vi.waitFor(() => expect(http.request).toHaveBeenCalledTimes(1));
  client.clearCsrf();
  sent.reject(csrfRejected());
  await expect(write).rejects.toEqual({ code: 'SESSION_CHANGED' });
  expect(http.request).toHaveBeenCalledTimes(1);
  expect(http.get).toHaveBeenCalledTimes(1);
});
