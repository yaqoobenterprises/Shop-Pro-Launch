import {beforeEach,afterEach, describe, expect, it, vi } from 'vitest';
import * as policy from '../src/services/ledgerReadPolicy';
import * as supabase from '../src/lib/supabase';
import { ledgerService } from '../src/services/ledgerService';
import { prepareSettingsExport } from '../src/services/settingsExportService';
import type { Transaction } from '../src/types/ledger';

beforeEach(()=>{vi.spyOn(policy,'requireAuthoritativeCloudRead').mockResolvedValue(undefined);vi.spyOn(supabase,'getSupabaseClient').mockReturnValue({rpc:vi.fn().mockResolvedValue({data:[],error:null})} as never);});
afterEach(() => vi.restoreAllMocks());

describe('settings record exports', () => {
  it('requires the complete cloud reader and includes voided records with exact paisa', async () => {
    const rows = [{ id: 'tx-1', status: 'void', amount_paisa: 12345, category_name: 'Parts' }] as Transaction[];
    const read = vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockResolvedValue(rows);
    const result = await prepareSettingsExport('json');
    expect(read).toHaveBeenCalledWith({ status: 'all' }, { requireCloudSource: true });
    expect(JSON.parse(result.content).tables.transactions).toEqual(rows);
    expect(JSON.parse(result.content).tables).toHaveProperty("party_payments");
    expect(JSON.parse(result.content).tables).toHaveProperty("inventory_movements");
    expect(result.filename).toMatch(/^shop_pro_records_\d{4}-\d{2}-\d{2}\.json$/);
  });

  it('quotes register text and neutralizes spreadsheet formulas in CSV', async () => {
    vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockResolvedValue([{
      id: 'tx-1', business_date: '2026-12-02', device_entry_time: '12:30', type: 'income',
      category_name: '=HYPERLINK("bad")', amount_paisa: 12345, raw_text: 'Parts, "screen"\nrepair',
      status: 'posted', created_by_name: 'Owner',
    }] as Transaction[]);
    const result = await prepareSettingsExport('csv');
    expect(result.content).toContain('"amount_paisa"');
    expect(result.content).toContain('"12345"');
    expect(result.content).toContain('"\'=HYPERLINK(""bad"")"');
    expect(result.content).toContain('"Parts, ""screen""\nrepair"');
    expect(result.content.charCodeAt(0)).toBe(0xfeff);
  });

  it('does not prepare a partial or offline export when the cloud read fails', async () => {
    vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockRejectedValue(new Error('Export stopped: incomplete read'));
    await expect(prepareSettingsExport('csv')).rejects.toThrow('incomplete read');
  });
});
