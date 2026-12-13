import { useEffect, useRef, useState } from 'react';
import { partySample } from './partySample';
import { partyService } from '../../services/partyService';
import type { PartyKind, PartyPage, PartyStatement } from '../../types/parties';
const message = (failure: unknown) => failure instanceof Error ? failure.message : 'Records could not load. Please retry.';
export function usePartyBook(org: string, kind: PartyKind, selected: string | null, version: number, outstanding: boolean, sample: boolean) {
  const service: Pick<typeof partyService, 'list' | 'statement'> = sample ? partySample : partyService;
  const [search, setSearch] = useState(''), [scope, setScope] = useState(outstanding ? 'unpaid' : 'all'), [state, setState] = useState('active');
  const [page, setPage] = useState<PartyPage | null>(null), [statement, setStatement] = useState<PartyStatement | null>(null);
  const [loading, setLoading] = useState(true), [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState(''), [detailError, setDetailError] = useState('');
  const [moreBusy, setMoreBusy] = useState(false), [detailMoreBusy, setDetailMoreBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const listGeneration = useRef(0), detailGeneration = useRef(0);
  // State belongs to this exact filter/contact snapshot; late responses cannot replace it.
  useEffect(() => {
    let active = true; const generation = ++listGeneration.current;
    setLoading(true); setError(''); setPage(null);
    const timer = setTimeout(() => {
      service.list(org, { kind, search, scope, state }).then(result => { if (active) setPage(result); })
        .catch(failure => { if (active) setError(message(failure)); }).finally(() => { if (active) setLoading(false); });
    }, 200);
    return () => { active = false; listGeneration.current = generation + 1; clearTimeout(timer); };
  }, [org, kind, search, scope, state, version, retry, service]);
  useEffect(() => {
    let active = true; const generation = ++detailGeneration.current;
    setStatement(null); setDetailError(''); setDetailLoading(Boolean(selected));
    if (selected) service.statement(org, selected).then(result => { if (active) setStatement(result); })
      .catch(failure => { if (active) setDetailError(message(failure)); }).finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; detailGeneration.current = generation + 1; };
  }, [org, selected, version, retry, service]);
  // Pagination responses also need the same lifecycle guard as initial reads.
  useEffect(() => { setMoreBusy(false); setDetailMoreBusy(false); }, [org, kind, search, scope, state, selected, version, retry]);
  useEffect(() => {
    const reload = () => setRetry(value => value + 1);
    const visible = () => { if (document.visibilityState === 'visible') reload(); };
    window.addEventListener('online', reload); window.addEventListener('focus', reload); document.addEventListener('visibilitychange', visible);
    return () => { window.removeEventListener('online', reload); window.removeEventListener('focus', reload); document.removeEventListener('visibilitychange', visible); };
  }, []);
  return { search, setSearch, scope, setScope, state, setState, page, statement, loading, detailLoading, error, detailError,
    moreBusy, detailMoreBusy, reload: () => setRetry(value => value + 1),
    loadMore: async () => {
      if (!page?.cursor || moreBusy) return;
      const source = page, generation = listGeneration.current; setMoreBusy(true); setError('');
      try {
        const next = await service.list(org, { kind, search, scope, state, after: source.cursor });
        setPage(current => current === source ? { ...next, rows: [...source.rows, ...next.rows] } : current);
      } catch (failure) { if (generation === listGeneration.current) setError(message(failure)); }
      finally { if (generation === listGeneration.current) setMoreBusy(false); }
    },
    loadStatementMore: async (section: 'documents' | 'payments') => {
      if (!statement || !selected || detailMoreBusy) return;
      const source = statement, generation = detailGeneration.current, cursor = section === 'documents' ? source.documentsCursor : source.paymentsCursor;
      if (!cursor) return;
      setDetailMoreBusy(true); setDetailError('');
      try {
        const next = await service.statement(org, selected, { [`${section}After`]: cursor });
        setStatement(current => current === source ? { ...source, contact: next.contact, summary: next.summary,
          [section]: [...source[section], ...next[section]], [`${section}More`]: next[`${section}More`],
          [`${section}Cursor`]: next[`${section}Cursor`], asOf: next.asOf } : current);
      } catch (failure) { if (generation === detailGeneration.current) setDetailError(message(failure)); }
      finally { if (generation === detailGeneration.current) setDetailMoreBusy(false); }
    },
  };
}
