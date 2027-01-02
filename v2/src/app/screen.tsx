import { lazy, useEffect, useState, type ComponentType, type ReactNode } from "react";
type Module = { default: ComponentType };
const loaders: (() => Promise<unknown>)[] = [];
/** Loads these too once the first screen is open: parts that open over a screen. */
export const warm = (...loads: (() => Promise<unknown>)[]) => {
  loaders.push(...loads);
};
/** A screen that loads by itself when opened, or quietly beforehand. Once loaded it opens in the same frame. */
export function screen(load: () => Promise<Module>): ComponentType {
  let ready: ComponentType | undefined;
  const get = () =>
    load().then(m => {
      ready = m.default;
      return m;
    });
  const Lazy = lazy(get);
  loaders.push(() => (ready ? Promise.resolve() : get()));
  return function Screen() {
    // Chosen once, when the screen opens: changing it later would throw away what is typed there.
    const [Page] = useState<ComponentType>(() => ready ?? Lazy);
    return <Page />;
  };
}
/** Loads the other screens one at a time while nothing else happens, after the first one is open. */
export function useWarmScreens(open: boolean) {
  useEffect(() => {
    if (!open || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let stopped = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const queue = [...loaders],
      next = () => {
        const load = queue.shift();
        if (stopped || !load) return;
        // A screen that cannot load now loads, or explains itself, when it is opened.
        void load()
          .catch(() => {})
          .then(() => {
            timer = setTimeout(next, 50);
          });
      };
    timer = setTimeout(next, 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [open]);
}
/** Nothing for the first moment, so a quick screen does not flash an outline. */
export function Later({ children, after = 150 }: { children: ReactNode; after?: number }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDue(true), after);
    return () => clearTimeout(t);
  }, [after]);
  return due ? <>{children}</> : null;
}
