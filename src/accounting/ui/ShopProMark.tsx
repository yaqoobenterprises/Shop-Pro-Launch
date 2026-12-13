/** Ledger-line mark supplied by the owner's design reference. */
export function ShopProMark({ size = 32 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" focusable="false">
      <path fill="currentColor" d="M8 3H29L24 8H9Q7 8 7 10Q7 12 9 12H22Q30 12 30 20.5Q30 29 22 29H3L8 24H22Q25 24 25 21Q25 18 22 18H9Q2 18 2 10.5Q2 5 8 3Z" />
    </svg>
  );
}
