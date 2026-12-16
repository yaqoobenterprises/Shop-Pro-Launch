import { useEffect, useRef, useState, type RefObject } from "react";
import { useWorkspaceReadCache } from "../../context/WorkspaceReadCache";

/** A single clock per group. Revalidation and resizing never reset settled values. */
export function useOverviewEntrance(
  target: RefObject<HTMLElement | null>,
  ready: boolean,
  duration: number,
  animate = true,
  delay = 0,
  identity?: string,
) {
  const cache = useWorkspaceReadCache();
  const [motion, setMotion] = useState(() => {
    if ((identity && cache?.presentation.has(`entered:${identity}`)) || !animate || typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return "static";
    return typeof IntersectionObserver === "undefined" ? "enter" : "pending";
  });
  const [progress, setProgress] = useState(() => motion === "pending" ? 0 : 1);
  const done = progress === 1;
  useEffect(() => { if (done && ready && identity) cache?.presentation.set(`entered:${identity}`, true); }, [cache, done, ready, identity]);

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

/** Keep animation history inside the authenticated workspace, never in browser storage. */
export function useAnimatedNumber(identity: string, value: number | undefined, entrance: number, money = true) {
  const cache = useWorkspaceReadCache();
  const last = useRef(cache?.presentation.get(`number:${identity}`) as number | undefined);
  const shown = useRef(last.current ?? 0);
  const first = useRef(last.current === undefined);
  const [frameValue, setFrameValue] = useState(last.current);
  useEffect(() => {
    if (value === undefined) return;
    const previous = last.current;
    last.current = value;
    cache?.presentation.set(`number:${identity}`, value);
    if (previous === undefined) return;
    if (previous === value) { if (!first.current) setFrameValue(value); return; }
    first.current = false;
    const from = shown.current;
    let frame = 0, start: number | undefined;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const tick = (now: number) => {
      start ??= now;
      const progress = media?.matches ? 1 : Math.min(1, (now - start) / 600);
      const amount = progress === 1 ? value : Math.round(from + (value - from) * (1 - (1 - progress) ** 3));
      shown.current = amount;
      setFrameValue(amount);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, cache, identity]);
  const display = value === undefined ? undefined : first.current ? money ? countPaisa(value, entrance) : Math.round(value * entrance) : frameValue ?? value;
  if (display !== undefined) shown.current = display;
  return display;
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
