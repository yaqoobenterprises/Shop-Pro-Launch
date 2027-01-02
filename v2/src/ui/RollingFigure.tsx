import { useLayoutEffect, useRef, useState } from "react";
import { formatMoney } from "../lib/money";
const STRIP = Array.from({ length: 20 }, (_, i) => i % 10);
/** A money figure whose digits roll into place on first show and whenever the value changes.
 *  Each digit is a 0–9 strip that stops exactly on the real digit, so the figure is always exact
 *  once it settles. The accessible name is the plain amount. Reduced motion shows it at once. */
export function RollingFigure({ paisa, delay = 0 }: { paisa: number; delay?: number }) {
  const text = formatMoney(paisa < 0 ? -paisa : paisa),
    neg = paisa < 0;
  const previous = useRef<string | null>(null);
  const [state, setState] = useState<{ from: string | null; go: boolean }>({ from: null, go: false });
  useLayoutEffect(() => {
    setState({ from: previous.current, go: false });
    previous.current = text;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setState(s => ({ ...s, go: true })));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [text]);
  const digits = text.replace(/\D/g, ""),
    fromDigits = state.from?.replace(/\D/g, "") ?? null;
  let d = 0;
  const cells = [...text].map((c, i) => {
    if (!/\d/.test(c))
      return (
        <span key={i} className="dg-s">
          {c}
        </span>
      );
    const fromRight = digits.length - 1 - d++,
      target = 10 + Number(c);
    const before = fromDigits === null ? 0 : 10 + Number(fromDigits[fromDigits.length - 1 - fromRight] ?? 0);
    const at = state.go ? target : before;
    return (
      <span key={i} className="dg">
        <span
          className={`dg-strip${state.go ? " go" : ""}`}
          style={{ transform: `translateY(${-at * 1.12}em)`, transitionDelay: `${delay + d * 45}ms` }}
        >
          {STRIP.map((n, k) => (
            <span key={k}>{n}</span>
          ))}
        </span>
      </span>
    );
  });
  return (
    <span
      className={`roll-fig${neg ? " tone-neg" : ""}`}
      role="img"
      aria-label={formatMoney(paisa, { rs: true })}
    >
      <span className="roll-inner" aria-hidden="true">
        {neg && <span className="dg-s">−</span>}
        <span className="cur">Rs</span>
        {cells}
      </span>
    </span>
  );
}
