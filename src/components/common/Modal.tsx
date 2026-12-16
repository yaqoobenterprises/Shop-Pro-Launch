import { ReferenceControlsContext } from "./referenceControls";
import React, { useContext, useRef } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";
import { cn } from "../../lib/utils";

export interface ModalProps {
  isOpen: boolean;
  isBusy?: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl";
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}
const widths = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-lg", xl: "max-w-xl", "2xl": "max-w-2xl", "3xl": "max-w-3xl", "4xl": "max-w-4xl" };
/** Radix contains focus and handles Escape; retain the opener for programmatic dialogs. */
export const Modal: React.FC<ModalProps> = ({ isOpen, isBusy = false, onClose, title, description, children, maxWidth = "lg", returnFocusRef }) => {
  const referenceStyle = useContext(ReferenceControlsContext);
  const openingFocus = useRef<HTMLElement | null>(null);
  return <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !isBusy) onClose(); }}>
    <DialogContent hideClose={isBusy}
      onOpenAutoFocus={() => { openingFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => {
        const target = returnFocusRef?.current ?? openingFocus.current;
        if (!target?.isConnected || target === document.body) return;
        event.preventDefault();
        // A replacement/nested dialog keeps its focus; returning to a parent
        // dialog is safe only when that parent contains the initiating control.
        const openDialogs = [...document.querySelectorAll('[role="dialog"][data-state="open"]')];
        if (openDialogs.some(dialog => !dialog.contains(target))) return;
        target.focus();
      }}
      onEscapeKeyDown={event => { if (isBusy) { event.preventDefault(); event.stopPropagation(); } }} onInteractOutside={event => { if (isBusy) event.preventDefault(); }} className={cn("sp-dialog w-[calc(100%-2rem)] gap-0 p-0", widths[maxWidth], referenceStyle && "reference-dialog")}>
      <header className="sp-dialog-heading">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className={description ? "mt-1 text-sm" : "sr-only"}>{description || `${title} form and actions`}</DialogDescription>
      </header>
      <div className="sp-dialog-body">{children}</div>
    </DialogContent>
  </Dialog>;
};
