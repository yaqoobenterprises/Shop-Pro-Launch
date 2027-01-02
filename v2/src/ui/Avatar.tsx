import { useEffect, useState } from "react";
export function Avatar({ name, src, size = 32 }: { name: string; src?: string; size?: 24 | 32 | 40 | 64 }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(s => s[0])
      .join("")
      .toUpperCase() || "?";
  return (
    <span
      className={`avatar${size >= 64 ? " lg" : ""}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={name}
    >
      {src && !failed ? <img src={src} alt="" onError={() => setFailed(true)} /> : initials}
    </span>
  );
}
