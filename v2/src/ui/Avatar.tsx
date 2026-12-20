import { useState } from "react";
export function Avatar({
  name,
  src,
  size = 32,
}: {
  name: string;
  src?: string;
  size?: 24 | 32 | 40;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      className="avatar"
      style={{ width: size, height: size }}
      role="img"
      aria-label={name}
    >
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        name
          .split(/\s+/)
          .slice(0, 2)
          .map((s) => s[0])
          .join("")
          .toUpperCase()
      )}
    </span>
  );
}
