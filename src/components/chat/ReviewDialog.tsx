import React, { useRef } from "react";
import { Dialog, DialogContent, DialogDescription } from "../ui/dialog";
interface Props { children: React.ReactNode; busy: boolean; onCancel: () => void; batch?: boolean; returnFocusRef?: React.RefObject<HTMLElement | null> }
export function ReviewDialog({ children, busy, onCancel, batch, returnFocusRef }: Props) {
  const opener = useRef<HTMLElement | null>(null);
  return <Dialog open onOpenChange={open => { if (!open && !busy) onCancel(); }}><DialogContent hideClose aria-busy={busy} className={`sp-review-dialog ${batch ? "max-w-3xl" : "max-w-2xl"}`}
    onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
    onCloseAutoFocus={event => {
      const target = returnFocusRef?.current ?? opener.current;
      if (!target?.isConnected || target === document.body) return;
      event.preventDefault();
      const dialogs = [...document.querySelectorAll('[role="dialog"][data-state="open"]')];
      if (!dialogs.some(dialog => !dialog.contains(target))) target.focus();
    }}
    onEscapeKeyDown={event => { if (busy) { event.preventDefault(); event.stopPropagation(); } }} onInteractOutside={event => { if (busy) event.preventDefault(); }}>
    <DialogDescription className="sr-only">Review transaction details and account before posting to your cashbook.</DialogDescription>{children}
  </DialogContent></Dialog>;
}
