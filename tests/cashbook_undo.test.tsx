import React, { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UndoToast } from '../src/components/chat/UndoToast';

const props = { transactionId: 'first', categoryName: 'Printing', amountPaisa: 30091,
  onUndo: vi.fn().mockResolvedValue(undefined), onDismiss: vi.fn() };
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe('Cashbook immediate Undo notification', () => {
  it('does not restart expiry when parent callback identities change', async () => {
    vi.useFakeTimers();
    const first = vi.fn(), latest = vi.fn();
    const { rerender } = render(<UndoToast {...props} onDismiss={first} />);
    await advance(4000);
    rerender(<UndoToast {...props} onDismiss={latest} />);
    await advance(2000);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('pauses expiry for hover and keyboard focus, resuming only when both end', async () => {
    vi.useFakeTimers();
    const dismiss = vi.fn();
    render(<UndoToast {...props} onDismiss={dismiss} />);
    const undo = screen.getByRole('button', { name: 'Undo', exact: true });
    const notice = undo.closest('.cashbook-undo')!;
    await advance(2000);
    fireEvent.mouseEnter(notice); fireEvent.focus(undo);
    await advance(8000);
    fireEvent.mouseLeave(notice);
    await advance(2000);
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.blur(undo, { relatedTarget: null });
    await advance(4000);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('blocks duplicate actions and expiry while undo is pending, then dismisses on success', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const undo = vi.fn(() => new Promise<void>(resolve => { finish = resolve; })), dismiss = vi.fn();
    render(<UndoToast {...props} onUndo={undo} onDismiss={dismiss} />);
    const action = screen.getByRole('button', { name: 'Undo', exact: true });
    fireEvent.click(action); fireEvent.click(action);
    expect(undo).toHaveBeenCalledExactlyOnceWith('first');
    expect(screen.getByRole('button', { name: 'Undoing…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Dismiss entry notification' })).toBeDisabled();
    await advance(12000);
    expect(dismiss).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps an uncertain failure visible and offers review without retrying the financial action', async () => {
    vi.useFakeTimers();
    const undo = vi.fn().mockRejectedValue(new Error('Connection lost.')), dismiss = vi.fn(), review = vi.fn();
    render(<UndoToast {...props} onUndo={undo} onDismiss={dismiss} onReview={review} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo', exact: true })); });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not confirm undo. Connection lost.');
    expect(document.activeElement).toBe(screen.getByRole('alert'));
    await advance(20000);
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Review entries' }));
    expect(review).toHaveBeenCalledOnce();
    expect(undo).toHaveBeenCalledOnce();
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it('uses a persistent useful fallback when a failure has no message', async () => {
    vi.useFakeTimers();
    const dismiss = vi.fn();
    render(<UndoToast {...props} onUndo={vi.fn().mockRejectedValue(new Error(''))} onDismiss={dismiss} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo', exact: true })); });
    expect(screen.getByRole('alert')).toHaveTextContent('The request did not complete.');
    await advance(10000);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('restores the input after a focused undo, but automatic expiry never takes focus', async () => {
    vi.useFakeTimers();
    function Notice({ onUndo, onDismiss }: { onUndo: () => Promise<void>; onDismiss: () => void }) {
      const input = useRef<HTMLInputElement>(null);
      return <><input ref={input} aria-label="Entry input" /><UndoToast {...props} onUndo={onUndo} onDismiss={onDismiss} returnFocusRef={input} /></>;
    }
    const { unmount } = render(<Notice onUndo={vi.fn().mockResolvedValue(undefined)} onDismiss={vi.fn()} />);
    const action = screen.getByRole('button', { name: 'Undo', exact: true });
    action.focus();
    await act(async () => { fireEvent.click(action); });
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Entry input' }));
    unmount();
    render(<Notice onUndo={vi.fn().mockResolvedValue(undefined)} onDismiss={vi.fn()} />);
    await advance(6000);
    expect(document.activeElement).not.toBe(screen.getByRole('textbox', { name: 'Entry input' }));
  });

  it('does not move focus back if the user moved elsewhere during the request', async () => {
    let finish!: () => void;
    const input = React.createRef<HTMLInputElement>();
    render(<><input ref={input} aria-label="Entry input" /><button>Other action</button>
      <UndoToast {...props} returnFocusRef={input} onUndo={() => new Promise<void>(resolve => { finish = resolve; })} /></>);
    const action = screen.getByRole('button', { name: 'Undo', exact: true });
    action.focus(); fireEvent.click(action);
    const other = screen.getByRole('button', { name: 'Other action' }); other.focus();
    await act(async () => finish());
    expect(document.activeElement).toBe(other);
  });

  it('does not let an older pending request dismiss a newly keyed notification', async () => {
    let finish!: () => void;
    const oldDismiss = vi.fn(), nextDismiss = vi.fn();
    const { rerender } = render(<UndoToast key="first" {...props} onUndo={() => new Promise<void>(resolve => { finish = resolve; })} onDismiss={oldDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo', exact: true }));
    rerender(<UndoToast key="next" {...props} transactionId="next" categoryName="Paper" onDismiss={nextDismiss} />);
    await act(async () => finish());
    expect(oldDismiss).not.toHaveBeenCalled();
    expect(nextDismiss).not.toHaveBeenCalled();
    expect(screen.getByText('Paper')).toBeTruthy();
  });
});
