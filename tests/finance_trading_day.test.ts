// @vitest-environment node
import { it } from 'vitest';
import { verifyTradingDay } from '../scripts/verify_trading_day.mjs';
import { DAY, FINANCE_SHOP, financeDatabase } from './fixtures/financeDatabase';

it('reconciles the owner acceptance day from openings through stock, AR/AP, agency money and closing cash', async () => {
  const fixture = await financeDatabase(DAY);
  try {
    await verifyTradingDay((name, args) => {
      const entries = Object.entries(args);
      return fixture.rpc(name, entries.map(([, value]) => value && typeof value === 'object' ? JSON.stringify(value) : value));
    }, FINANCE_SHOP, DAY);
  } finally { await fixture.close(); }
});
