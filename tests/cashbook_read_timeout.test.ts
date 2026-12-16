import { describe, expect, it, vi } from 'vitest';
import { cashbookRpc } from '../src/services/cashbookRpc';

describe('Cash Book transport deadlines', () => {
  it('attaches an abortable deadline to read requests without replaying them', () => {
    const request = { abortSignal: vi.fn().mockReturnThis() };
    const client = { rpc: vi.fn(() => request) };
    expect(cashbookRpc('cashbook_read_revision', undefined, client as never)).toBe(request);
    expect(client.rpc).toHaveBeenCalledTimes(1);
    const signal = request.abortSignal.mock.calls[0][0] as AbortSignal;
    expect(signal.aborted).toBe(false);
    expect(typeof signal.addEventListener).toBe('function');
  });
  it('does not impose a read timeout or automatic retry on a financial write', () => {
    const request = { abortSignal: vi.fn().mockReturnThis() };
    const client = { rpc: vi.fn(() => request) };
    cashbookRpc('commit_paper_register', { p_batch: 'batch', p_expected: 1 }, client as never);
    expect(request.abortSignal).not.toHaveBeenCalled();
    expect(client.rpc).toHaveBeenCalledTimes(1);
  });
});
