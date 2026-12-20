import { describe, it, expect } from 'vitest';
import { freshDb } from './setup';

describe('core schema', () => {
  it('applies cleanly and protects financial tables', async () => {
    const db = await freshDb();
    const t = await db.query(`select count(*)::int n from pg_tables where schemaname = 'public'`);
    expect((t.rows[0] as any).n).toBeGreaterThanOrEqual(10);
    await expect(db.exec(`truncate public.entry_lines`)).rejects.toThrow(/cannot be truncated/);
  });
});
