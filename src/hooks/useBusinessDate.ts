import { useState } from "react";
import { getKarachiBusinessDate } from "../lib/dates";
/** Keep an open page's date stable; navigation or reload picks up the current day. */
export function useBusinessDate() {
  const [date] = useState(getKarachiBusinessDate);
  return date;
}
