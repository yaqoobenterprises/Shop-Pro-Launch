import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

interface Item { id: string; name: string }
interface Props {
  items: readonly Item[]; selected: string; label: string; disabled?: boolean; onSelect: (id: string) => void;
}

/** A single row of real categories. Motion never changes the selected category. */
export function CashbookCategoryLoop({ items, selected, label, disabled = false, onSelect }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const original = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [manualPause, setManualPause] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const itemKey = JSON.stringify(items.map(({ id, name }) => [id, name]));

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(Boolean(media?.matches));
    update();
    media?.addEventListener?.("change", update);
    return () => media?.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    const container = viewport.current, group = original.current;
    if (!container || !group) return;
    const measure = () => {
      const next = group.offsetWidth > container.clientWidth + 1;
      setOverflow(next);
      if (!next) container.scrollLeft = 0;
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined;
    observer?.observe(container);
    observer?.observe(group);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [itemKey]);

  // Always keep the keyboard-accessible originals reachable, including after pausing.
  useEffect(() => {
    const container = viewport.current, group = original.current;
    if (reduced && container && group && container.scrollLeft >= group.offsetWidth) {
      container.scrollLeft = Math.max(0, container.scrollLeft - group.offsetWidth);
    }
  }, [reduced]);

  useEffect(() => {
    if (!overflow || reduced || manualPause || hovered || focused || disabled) return;
    const container = viewport.current, group = original.current;
    if (!container || !group) return;
    let frame = 0, previous: number | undefined;
    let position = container.scrollLeft;
    const advance = (time: number) => {
      if (previous !== undefined && !document.hidden && group.offsetWidth > 0) {
        // 24px/s; cap delayed frames so returning to a tab does not jump.
        position = (position + Math.min(time - previous, 50) * 0.024) % group.offsetWidth;
        container.scrollLeft = position;
      }
      previous = time;
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [overflow, reduced, manualPause, hovered, focused, disabled, itemKey]);

  const chip = (item: Item, duplicate = false) => <button type="button" key={item.id}
    tabIndex={duplicate ? -1 : undefined} aria-pressed={selected === item.id} disabled={disabled}
    onMouseDown={duplicate ? event => event.preventDefault() : undefined}
    onClick={() => { setManualPause(true); onSelect(item.id); }}>{item.name}</button>;

  return <div className="cashbook-category-loop" role="group" aria-label={label}>
    <div ref={viewport} className="cashbook-category-shortcuts"
      onPointerEnter={event => { if (event.pointerType === "mouse" || event.pointerType === "pen") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={event => { if (event.pointerType === "touch") setManualPause(true); }}
      onWheel={() => setManualPause(true)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
      <div ref={original} className="cashbook-category-track">{items.map(item => chip(item))}</div>
      {overflow && !reduced && <div className="cashbook-category-track" aria-hidden="true">{items.map(item => chip(item, true))}</div>}
    </div>
    {overflow && !reduced && <button type="button" className="cashbook-category-motion"
      aria-label={manualPause ? "Resume category animation" : "Pause category animation"}
      title={manualPause ? "Resume" : "Pause"} disabled={disabled}
      onClick={() => setManualPause(value => !value)}>
      {manualPause ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
    </button>}
  </div>;
}
