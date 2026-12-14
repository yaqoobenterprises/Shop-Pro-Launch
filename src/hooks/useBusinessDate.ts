import { useEffect, useState } from "react";
import { getKarachiBusinessDate } from "../lib/dates";
/** Refresh business day at midnight or after a sleeping tab returns. */
export function useBusinessDate() {
  const [date, setDate] = useState(getKarachiBusinessDate);
  useEffect(() => {
    const update = () => setDate(getKarachiBusinessDate());
    const interval = window.setInterval(update, 15000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", update); document.removeEventListener("visibilitychange", update); };
  }, []);
  return date;
}
