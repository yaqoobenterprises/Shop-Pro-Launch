import { afterAll, beforeAll, expect, it } from "vitest";
import { finish, connect, create, template, type Shop } from "./server";
import { BEFORE, compare } from "./work";

const only = process.env.ORACLE_SEED,
  RUNS = Number(process.env.ORACLE_RUNS ?? 200),
  seeds = only ? [Number(only)] : Array.from({ length: RUNS }, (_, i) => i + 1);
let base: string;
beforeAll(async () => {
  base = await template(BEFORE);
});
afterAll(finish);

it(`${seeds.length} runs: every answer, line, balance and report is as before`, async () => {
  const waiting = [...seeds],
    failed: string[] = [],
    sum = { saved: 0, refused: 0, noted: 0 };
  const worker = async () => {
    for (let seed = waiting.shift(); seed !== undefined; seed = waiting.shift()) {
      const open: Shop[] = [];
      const shop = async (name: string) => {
        const db = await connect(name);
        open.push(db);
        return db;
      };
      try {
        const r = await compare({
          seed,
          before: 40,
          after: 120,
          // The real number too: with it these short runs make fewer notes.
          noteAfter: [0, 2, 7, 50][seed % 4]!,
          first: async () => shop(await create(base)),
          copy: async db => {
            // Nobody may be connected to a database while it is copied.
            const from = db as Shop;
            await from.close();
            const name = await create(from.name);
            Object.assign(from, await connect(from.name));
            return shop(name);
          },
        });
        for (const key of ["saved", "refused", "noted"] as const) sum[key] += r[key];
      } catch (e) {
        failed.push(`seed ${seed}: ${(e as Error).message}`);
        process.stdout.write(
          `ORACLE FAILED with seed ${seed}. Run it again: ORACLE_SEED=${seed} npm run test:pg -- oracle.pg\n`,
        );
      } finally {
        for (const db of open) await db.close().catch(() => {});
      }
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
  process.stdout.write(
    `Oracle: ${seeds.length} runs, ${sum.saved} changes saved, ${sum.refused} refused, ${sum.noted} notes left and checked\n`,
  );
  expect(failed).toEqual([]);
  // Otherwise the runs would prove little.
  if (!only) {
    expect(sum.saved).toBeGreaterThan(seeds.length * 60);
    expect(sum.noted).toBeGreaterThan(seeds.length * 5);
  }
});
