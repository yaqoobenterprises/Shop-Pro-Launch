import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiAccountantPanel } from '../src/components/chat/AiAccountantPanel';
import { buildLedgerMateContext } from '../src/services/ledgerMateContext';
import { checkLedgerMateHealth, sendLedgerMateMessage } from '../src/services/ledgerMateAiService';
import { prepareLedgerMateAction } from '../src/services/ledgerMateActionService';

vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ showToast: vi.fn() }) }));
vi.mock('../src/services/ledgerMateContext', () => ({ buildLedgerMateContext: vi.fn() }));
vi.mock('../src/services/ledgerMateActionService', () => ({ prepareLedgerMateAction: vi.fn() }));
vi.mock('../src/services/ledgerMateAiService', () => ({ checkLedgerMateHealth: vi.fn(), sendLedgerMateMessage: vi.fn() }));
const summary = { business_date: '2026-12-03', income_paisa: 0, expense_paisa: 0, net_profit_paisa: 0,
  capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0, transaction_count: 0 };
const props = { summary, userId: 'owner', organizationId: 'test-shop', isCloudAccount: false };
const input = () => screen.getByRole('textbox', { name: 'Message LedgerMate AI' });
async function send() {
  await waitFor(() => expect(input()).toBeEnabled());
  fireEvent.change(input(), { target: { value: 'Explain today’s expenses' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled());
  expect(screen.queryByText('Ready', { exact: true })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkLedgerMateHealth).mockResolvedValue({ status: 'ready', model: 'test-model', provider: 'Test' });
  vi.mocked(buildLedgerMateContext).mockResolvedValue('Exact verified context');
  vi.mocked(prepareLedgerMateAction).mockResolvedValue(null);
  vi.mocked(sendLedgerMateMessage).mockImplementation(async (_messages, _context, delta) => {
    delta('Complete answer'); return { reply: 'Complete answer', model: 'test-model' };
  });
});

describe('LedgerMate response recovery', () => {
  it('retries context failure without duplicating the question or calling the provider early', async () => {
    vi.mocked(buildLedgerMateContext).mockRejectedValueOnce(new Error('Ledger context unavailable.'));
    render(<AiAccountantPanel {...props} />);
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent('Ledger context unavailable.');
    expect(sendLedgerMateMessage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry response' }));
    await screen.findByText('Complete answer');
    expect(document.querySelectorAll('.lm-message-row.user')).toHaveLength(1);
    expect(buildLedgerMateContext).toHaveBeenCalledTimes(2);
    expect(sendLedgerMateMessage).toHaveBeenCalledTimes(1);
  });

  it('marks streamed output incomplete and replaces it on direct retry', async () => {
    vi.mocked(sendLedgerMateMessage).mockImplementationOnce(async (_messages, _context, delta) => {
      delta('Partial expense figure'); throw new Error('Stream interrupted.');
    });
    render(<AiAccountantPanel {...props} />);
    await send();
    await screen.findByRole('alert');
    expect(screen.getByText('Partial expense figure')).toBeTruthy();
    expect(screen.getByText(/Incomplete response/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy response' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry response' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Retry response' }));
    await screen.findByText('Complete answer');
    expect(screen.queryByText('Partial expense figure')).toBeNull();
    expect(screen.queryByText(/Incomplete response/)).toBeNull();
    expect(document.querySelectorAll('.lm-message-row.user')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Copy response' })).toBeEnabled();
  });

  it('stops immediately during a blocked context read and never sends its later result', async () => {
    let finish!: (value: string) => void;
    vi.mocked(buildLedgerMateContext).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    render(<AiAccountantPanel {...props} />);
    await send();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop response' }));
    await screen.findByText('Response stopped. Your question is retained.');
    expect(input()).toBeEnabled();
    await act(async () => finish('Late context'));
    expect(sendLedgerMateMessage).not.toHaveBeenCalled();
  });

  it('aborts the provider signal, discards late deltas and retains stopped output as incomplete', async () => {
    let latest!: (delta: string) => void;
    let signal!: AbortSignal;
    vi.mocked(sendLedgerMateMessage).mockImplementationOnce((_messages, _context, delta, abort) => {
      signal = abort!; latest = delta; delta('First text');
      return new Promise((_resolve, reject) => abort!.addEventListener('abort', () => reject(abort!.reason), { once: true }));
    });
    render(<AiAccountantPanel {...props} />);
    await send();
    await screen.findByText('First text');
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }));
    await screen.findByRole('alert');
    expect(signal.aborted).toBe(true);
    act(() => latest('Late text'));
    expect(screen.queryByText(/Late text/)).toBeNull();
    expect(screen.getByText(/Incomplete response/)).toBeTruthy();
  });

  it('preserves a completed answer when regeneration fails', async () => {
    render(<AiAccountantPanel {...props} />);
    await send(); await screen.findByText('Complete answer');
    vi.mocked(sendLedgerMateMessage).mockRejectedValueOnce(new Error('Regeneration failed.'));
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate response' }));
    await screen.findByRole('alert');
    expect(screen.getByText('Complete answer')).toBeTruthy();
    expect(document.querySelectorAll('.lm-message-row.user')).toHaveLength(1);
  });

  it('does not let a late response from an old user appear in the new scope', async () => {
    let finish!: (value: { reply: string; model: string }) => void;
    let delta!: (value: string) => void;
    vi.mocked(sendLedgerMateMessage).mockImplementationOnce((_messages, _context, onDelta) => {
      delta = onDelta; return new Promise(resolve => { finish = resolve; });
    });
    const { rerender } = render(<AiAccountantPanel {...props} />);
    await send();
    await waitFor(() => expect(sendLedgerMateMessage).toHaveBeenCalledOnce());
    rerender(<AiAccountantPanel {...props} userId="other-owner" organizationId="other-shop" />);
    await act(async () => { delta('Old financial context'); finish({ reply: 'Old financial context', model: 'test-model' }); });
    expect(screen.queryByText('Old financial context')).toBeNull();
    expect(input()).toBeEnabled();
  });
});
