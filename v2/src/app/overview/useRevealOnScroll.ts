import { useEffect, useRef } from "react";

/** Cards already on screen rise in when the page opens; cards further down wait, with their charts,
 *  and rise in once as they scroll into view. */
export function useRevealOnScroll() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const cards = [...root.querySelectorAll<HTMLElement>(".reveal")].filter(
      c => c.getBoundingClientRect().top > innerHeight * 0.85,
    );
    cards.forEach(c => {
      c.classList.add("waiting");
      c.style.animationDelay = "0ms";
    });
    const seen = new IntersectionObserver(
      found => {
        for (const f of found)
          if (f.isIntersecting) {
            f.target.classList.remove("waiting");
            seen.unobserve(f.target);
          }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.12 },
    );
    cards.forEach(c => seen.observe(c));
    return () => seen.disconnect();
  }, []);
  return ref;
}
