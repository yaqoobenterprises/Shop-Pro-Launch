/** Remembers whether the person last used a keyboard or a pointer (mouse, touch, pen), as
 *  data-input on the root element. The CSS shows the focus ring on buttons and tabs only for
 *  keyboard use, so a click never leaves a ring behind, while Tab always shows one. */
export function trackInputModality(
  root: HTMLElement = document.documentElement,
  target: Pick<Window, "addEventListener" | "removeEventListener"> = window,
) {
  const keyboard = (e: KeyboardEvent) => {
    if (!e.metaKey && !e.ctrlKey && !e.altKey) root.dataset.input = "keyboard";
  };
  const pointer = () => {
    root.dataset.input = "pointer";
  };
  target.addEventListener("keydown", keyboard, true);
  target.addEventListener("pointerdown", pointer, true);
  return () => {
    target.removeEventListener("keydown", keyboard, true);
    target.removeEventListener("pointerdown", pointer, true);
  };
}
