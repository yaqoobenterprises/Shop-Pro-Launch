import { useEffect, useState, type RefObject } from "react";

/** A single clock per group. Revalidation and resizing never reset settled values. */
export function useOverviewEntrance(
  target: RefObject<HTMLElement | null>,
  ready: boolean,
  duration: number,
  animate = true,
  delay = 0,
) {
  const [motion, setMotion] = useState(() => {
    if (!animate || typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return "static";
    return typeof IntersectionObserver === "undefined" ? "enter" : "pending";
  });
  const [progress, setProgress] = useState(() => motion === "pending" ? 0 : 1);
  const done = progress === 1;

  useEffect(() => {
    const element = target.current;
    if (!ready || !element || done) return;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now + delay;
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      setProgress(1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setMotion("enter");
      frame = requestAnimationFrame(tick);
    }, { threshold: .3 });
    const finish = () => {
      if (media?.matches || typeof requestAnimationFrame === "undefined") {
        observer.disconnect();
        if (frame) cancelAnimationFrame(frame);
        setMotion("static");
        setProgress(1);
      }
    };
    observer.observe(element);
    finish();
    media?.addEventListener?.("change", finish);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      media?.removeEventListener?.("change", finish);
    };
  }, [target, ready, duration, delay, done]);
  return { motion, progress };
}

// Round intermediate frames to whole units only. Never round the settled paisa.
export function countPaisa(value: number, progress: number) {
  return progress === 1 ? value : Math.trunc(value * progress / 100) * 100;
}

/** Horizontal tangents keep the curve within each pair of actual observations. */
export function smoothPath(points: [number, number][]) {
  return points.map(([x, y], i) => {
    if (!i) return `M${x} ${y}`;
    const [previousX, previousY] = points[i - 1];
    const mid = (previousX + x) / 2;
    return `C${mid} ${previousY},${mid} ${y},${x} ${y}`;
  }).join("");
}
