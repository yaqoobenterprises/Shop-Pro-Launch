import { useEffect } from "react";
import { useRouter } from "../navigation";

/** The keyboard shortcuts that work on every page. Typing in a field or an open window turns them off. */
export function useShortcuts({
  openPalette,
  newEntry,
  openKeys,
}: {
  openPalette: (open: boolean) => void;
  newEntry: () => void;
  openKeys: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    let then = 0;
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]"))
        return;
      if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]'))
        return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "k") {
        event.preventDefault();
        openPalette(true);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (then && Date.now() - then < 900) {
        then = 0;
        const target = (
          {
            o: "overview",
            t: "transactions",
            p: "people",
            l: "ledger",
            j: "journal",
            r: "receivables",
            a: "accounts",
            b: "balance",
          } as Record<string, string>
        )[key];
        if (target) {
          event.preventDefault();
          router.navigate(`/${target}`);
        }
        return;
      }
      if (key === "g") then = Date.now();
      if (key === "n") {
        event.preventDefault();
        newEntry();
      }
      if (key === "?") {
        event.preventDefault();
        openKeys();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [router, openPalette, newEntry, openKeys]);
}
