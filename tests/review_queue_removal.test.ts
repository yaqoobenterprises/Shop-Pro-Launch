// @vitest-environment node
import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
it('keeps retired review queue logic out of the live ledger service',()=>{
 const source=readFileSync(new URL('../src/services/ledgerService.ts',import.meta.url),'utf8');
 expect(source).not.toContain('parkInReviewQueue');expect(source).not.toContain('updateReviewQueueStatus');
});
