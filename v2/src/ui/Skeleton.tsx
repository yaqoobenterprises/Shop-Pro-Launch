import { useEffect, useState } from "react";
export function Skeleton({
  label = "Loading",
  width = "100%",
  height = 20,
}: {
  label?: string;
  width?: number | string;
  height?: number;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 150);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      className="skeleton"
      style={{ width, height, visibility: ready ? "visible" : "hidden" }}
      role="status"
      aria-label={label}
    />
  );
}
