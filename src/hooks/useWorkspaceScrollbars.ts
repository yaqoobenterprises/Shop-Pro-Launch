import { useEffect } from "react";

const SCROLL_REGIONS = "#main-content,#settings-main-content,.lm-messages,.lm-history-panel,.reports-modern__table-scroll,.sp-table-scroll";
export const SCROLLBAR_IDLE_MS = 950;

/** Reveal native scrollbar thumbs without changing scroll geometry or React state. */
export function useWorkspaceScrollbars() {
  useEffect(() => {
    const timers = new Map<Element, number>();
    let nearEdge: Element | null = null;

    function reveal(region: Element) {
      const previous = timers.get(region);
      if (previous !== undefined) window.clearTimeout(previous);
      region.setAttribute("data-scrollbar-active", "");
      timers.set(region, window.setTimeout(() => {
        region.removeAttribute("data-scrollbar-active");
        timers.delete(region);
      }, SCROLLBAR_IDLE_MS));
    }

    const onScroll = (event: Event) => {
      const region = event.target;
      if (region instanceof Element && region.matches(SCROLL_REGIONS)) reveal(region);
    };

    const setNearEdge = (region: Element | null) => {
      if (nearEdge === region) return;
      nearEdge?.removeAttribute("data-scrollbar-edge");
      nearEdge = region;
      nearEdge?.setAttribute("data-scrollbar-edge", "");
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !(event.target instanceof Element)) {
        setNearEdge(null);
        return;
      }
      const region = event.target.closest(SCROLL_REGIONS);
      if (!region || region.scrollHeight <= region.clientHeight) {
        setNearEdge(null);
        return;
      }
      const bounds = region.getBoundingClientRect();
      const near = event.clientY >= bounds.top && event.clientY <= bounds.bottom
        && Math.min(Math.abs(event.clientX - bounds.right), Math.abs(event.clientX - bounds.left)) <= 10;
      setNearEdge(near ? region : null);
    };

    const leave = () => setNearEdge(null);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);

    return () => {
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
      setNearEdge(null);
      timers.forEach((timer, region) => {
        window.clearTimeout(timer);
        region.removeAttribute("data-scrollbar-active");
      });
      timers.clear();
    };
  }, []);
}
