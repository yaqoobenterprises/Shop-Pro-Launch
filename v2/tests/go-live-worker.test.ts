// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { retireServiceWorkers } from '../src/retire-service-workers';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it('opens without service worker support', async () => {
  vi.stubGlobal('navigator', {});
  await expect(retireServiceWorkers()).resolves.toBeUndefined();
});
it('does not clear unrelated caches on an ordinary v2 visit', async () => {
  vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => [] } });
  const keys = vi.fn(); vi.stubGlobal('caches', { keys });
  await retireServiceWorkers(); expect(keys).not.toHaveBeenCalled();
});
it('a denied worker operation does not prevent app startup', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => [{ unregister: async () => { throw new Error('denied'); } }] } });
  await expect(retireServiceWorkers()).resolves.toBeUndefined();
  expect(warning).toHaveBeenCalledOnce();
});
