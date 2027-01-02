import { formatMoney } from "../lib/money";
/** A money figure with the small "Rs" in front, the same look as RollingFigure but still.
 *  The accessible name is the plain amount. */
export function MoneyFigure({ paisa }: { paisa: number }) {
  const neg = paisa < 0;
  return (
    <span
      className={`roll-fig${neg ? " tone-neg" : ""}`}
      role="img"
      aria-label={formatMoney(paisa, { rs: true })}
    >
      <span className="roll-inner" aria-hidden="true">
        {neg && <span className="dg-s">−</span>}
        <span className="cur">Rs</span>
        {formatMoney(neg ? -paisa : paisa)}
      </span>
    </span>
  );
}
