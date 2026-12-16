import React, { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LedgerMateSurface } from '../src/components/chat/LedgerMateSurface';

const base = () => ({ activeThread: null, threads: [], messages: [], error: null,
  online: true, checking: false, sending: false, actionBusy: false, syncStatus: 'synced' as const,
  healthModel: 'test', input: 'Retained question', pendingAction: null, historyOpen: true,
  showActionDetails: false, endRef: createRef<HTMLDivElement>(), textareaRef: createRef<HTMLTextAreaElement>(),
  setInput: vi.fn(), setError: vi.fn(), setHistoryOpen: vi.fn(), setShowActionDetails: vi.fn(),
  onCreateThread: vi.fn(), onChooseThread: vi.fn(), onClearHistory: vi.fn(), onSend: vi.fn(),
  onCopy: vi.fn(), onRegenerate: vi.fn(), onConfirmAction: vi.fn(), onCancelAction: vi.fn(), onRefresh: vi.fn(),
});
describe('LedgerMate history recovery surface', () => {
  it('explains cloud availability without offering a demo reconnect loop', () => {
    render(<LedgerMateSurface {...base()} online={false} cloudAvailable={false} historyOpen={false} />);
    expect(screen.getByText('Sign in to your cloud shop to use LedgerMate.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry connection' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });
  it('keeps loading and failed list states distinct from an empty history', () => {
    const props = base(), retry = vi.fn();
    const { rerender } = render(<LedgerMateSurface {...props} listLoading />);
    expect(screen.getByText('Loading conversations…')).toBeTruthy();
    expect(screen.queryByText('Your conversations will appear here.')).toBeNull();
    rerender(<LedgerMateSurface {...props} listError="Cloud conversations could not load." onRetryThreads={retry} />);
    expect(screen.queryByText('Your conversations will appear here.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry history list' }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('blocks sending from incomplete history and offers direct retry or a fresh chat', () => {
    const props = base(), retry = vi.fn();
    render(<LedgerMateSurface {...props} historyOpen={false} historyError="History read failed" onRetryHistory={retry} />);
    expect(screen.getByRole('textbox', { name: 'Message LedgerMate AI' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry conversation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new chat' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(props.onCreateThread).toHaveBeenCalledOnce();
  });
  it('renders a malformed retained thread date without crashing the history panel', () => {
    render(<LedgerMateSurface {...base()} threads={[{ id: 'old', title: 'Earlier question', created_at: '', updated_at: 'invalid' }]} />);
    expect(screen.getByText('Date unavailable')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Earlier question/ })).toBeTruthy();
  });
});
