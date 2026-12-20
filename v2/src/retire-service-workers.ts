/** Retire v1 workers without touching device books or pending IndexedDB work. */
export async function retireServiceWorkers(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map(registration => registration.unregister()));
    if (registrations.length && 'caches' in window) {
      await Promise.all((await caches.keys()).map(name => caches.delete(name)));
    }
  } catch {
    // A restricted browser must still be able to open its books.
    console.warn('Could not clear the previous offline app. Close old tabs and reload online.');
  }
}
