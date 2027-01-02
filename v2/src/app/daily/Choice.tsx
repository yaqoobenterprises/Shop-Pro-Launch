import type { CSSProperties } from "react";
import { Menu } from "../../ui/Menu";

export type ChoiceOption = {
  key: string;
  label: string;
  sub?: string;
  pressed: boolean;
  onPick?: () => void;
  menu?: { label: string; onSelect: () => void }[];
};
/** Options that fit on one line, each the same width. The white thumb slides under the chosen one in CSS. */
export function Choice({
  options,
  large,
  ...aria
}: {
  options: ChoiceOption[];
  large?: boolean;
  id?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const at = options.findIndex(o => o.pressed);
  return (
    <div
      {...aria}
      role="group"
      className={`choice${large ? " lg" : ""}`}
      style={{ "--n": options.length, "--i": Math.max(at, 0) } as CSSProperties}
    >
      {at >= 0 && <span className="thumb" aria-hidden="true" />}
      {options.map(o => {
        const body = (
          <>
            <span>{o.label}</span>
            {o.sub && (
              <>
                {" "}
                <small className="number">{o.sub}</small>
              </>
            )}
          </>
        );
        return o.menu ? (
          <Menu
            key={o.key}
            items={o.menu}
            trigger={
              <button type="button" aria-haspopup="menu">
                {body}
              </button>
            }
          />
        ) : (
          <button key={o.key} type="button" aria-pressed={o.pressed} onClick={o.onPick}>
            {body}
          </button>
        );
      })}
    </div>
  );
}
