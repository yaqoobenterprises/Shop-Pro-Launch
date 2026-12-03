import React, { useEffect, useRef, useState } from "react";
import { RotateCcw, CheckCircle2, LoaderCircle, AlertCircle, X } from "lucide-react";
import { formatPaisa } from "../../lib/money";

interface UndoToastProps {
  transactionId: string;
  categoryName: string;
  amountPaisa: number;
  onUndo: (id: string) => Promise<void>;
  onDismiss: () => void;
  onReview?: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  durationMs?: number;
}

/** A short-lived acknowledgement; interacting with it pauses expiry, never a financial request. */
export const UndoToast: React.FC<UndoToastProps> = ({
  transactionId, categoryName, amountPaisa, onUndo, onDismiss, onReview, returnFocusRef, durationMs = 6000,
}) => {
  const [progress, setProgress] = useState(100);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const root = useRef<HTMLDivElement>(null), errorRef = useRef<HTMLParagraphElement>(null);
  const busy = useRef(false), mounted = useRef(true), paused = useRef(false);
  paused.current = pending || Boolean(error) || hovered || focused;
  const dismiss = (restoreFocus = true) => {
    const target = returnFocusRef?.current;
    if (restoreFocus && target?.isConnected && !target.matches(":disabled")
      && (root.current?.contains(document.activeElement) || document.activeElement === document.body)
      && !document.querySelector('[role="dialog"][data-state="open"]')) target.focus();
    onDismiss();
  };
  const expire = useRef(() => dismiss(false));
  expire.current = () => dismiss(false);

  useEffect(() => {
    mounted.current = true;
    let remaining = durationMs, previous = Date.now();
    setProgress(100);
    const timer = setInterval(() => {
      const now = Date.now(), elapsed = now - previous;
      previous = now;
      if (paused.current) return;
      remaining = Math.max(0, remaining - elapsed);
      setProgress(remaining / durationMs * 100);
      if (remaining === 0) { clearInterval(timer); expire.current(); }
    }, 100);
    return () => { mounted.current = false; clearInterval(timer); };
  }, [transactionId, durationMs]);
  useEffect(() => { if (error && !pending) errorRef.current?.focus(); }, [error, pending]);

  const undo = async () => {
    if (busy.current || error) return;
    busy.current = true;
    paused.current = true;
    setPending(true);
    try {
      await onUndo(transactionId);
      if (mounted.current) dismiss();
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error && failure.message.trim() ? failure.message : "The request did not complete.");
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };

  return <div ref={root} className="cashbook-undo" aria-busy={pending}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    <div className="cashbook-undo__body">
      <span className="cashbook-saved-icon" aria-hidden="true">{pending ? <LoaderCircle className="cashbook-undo__spinner" size={20} /> : error ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}</span>
      <div className="cashbook-undo__copy">
        <p role="status">{pending ? "Undoing entry…" : error ? "Undo not confirmed" : "Entry posted"}</p>
        <strong>{categoryName}</strong><span className="num">{formatPaisa(amountPaisa)}</span>
      </div>
      <button type="button" aria-label="Dismiss entry notification" disabled={pending} onClick={() => dismiss()}><X size={18} aria-hidden="true" /></button>
    </div>
    {error ? <div className="cashbook-undo__recovery">
      <p ref={errorRef} tabIndex={-1} role="alert">Could not confirm undo. {error} Review the entry before trying again.</p>
      {onReview && <button type="button" onClick={() => { dismiss(false); onReview(); }}>Review entries</button>}
    </div> : <div className="cashbook-undo__actions"><small>History is retained when you undo.</small><button type="button" disabled={pending} onClick={() => void undo()}><RotateCcw size={15} aria-hidden="true" />{pending ? "Undoing…" : "Undo"}</button></div>}
    {!error && <div className="cashbook-undo__track" aria-hidden="true"><div style={{ width: `${progress}%` }} /></div>}
  </div>;
};
