import { useEffect, useState } from "react";

/** Reserve the layout immediately; only reveal a placeholder for a perceptible wait. */
export function useDelayedLoading(loading: boolean, delay = 200) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!loading) { setVisible(false); return; }
    const timer = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(timer);
  }, [loading, delay]);
  return loading && visible;
}
