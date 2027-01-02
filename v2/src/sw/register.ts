// Registers the app-shell worker (production only) and offers updates. Never reloads by itself.
import { toast } from "../ui/Toast";

const HOUR = 60 * 60 * 1000;

export async function registerServiceWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    const sw = navigator.serviceWorker;
    const registration = await sw.register("/sw.js", { scope: "/", updateViaCache: "none" });
    let offered = false,
      accepted = false;
    const offer = (worker: ServiceWorker | null) => {
      // A first install has no controller: that is not an update, there is nothing to reload into.
      if (!worker || !sw.controller || offered) return;
      offered = true;
      toast(
        "A new version of Shop Pro is ready",
        {
          label: "Reload",
          onClick: () => {
            accepted = true;
            worker.postMessage({ type: "SKIP_WAITING" });
          },
        },
        { persist: true },
      );
    };
    sw.addEventListener("controllerchange", () => {
      if (accepted) {
        accepted = false;
        location.reload();
        return;
      }
      // Another tab switched to the new version. This tab keeps working, and is asked, never forced.
      if (!offered) return;
      toast(
        "Shop Pro was updated in another tab",
        { label: "Reload", onClick: () => location.reload() },
        { persist: true },
      );
      offered = false;
    });
    if (registration.waiting) offer(registration.waiting);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed") offer(registration.waiting ?? worker);
      });
    });
    const check = () => {
      void registration.update().catch(() => undefined);
    };
    setInterval(check, HOUR);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
  } catch {
    // Opening the books must never depend on the worker.
    console.warn("Offline app is not available in this browser. Shop Pro still works while online.");
  }
}
