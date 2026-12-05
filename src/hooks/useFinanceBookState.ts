import { useEffect, useState } from 'react';
import { financeService } from '../services/financeService';
import type { FinanceStatus } from '../types/finance';

export function useFinanceBookState(org: string | undefined, userId: string | undefined, cloud: boolean, version: number) {
  const [value, setValue] = useState<{ scope: string; state: FinanceStatus['state'] } | null>(null);
  const scope = `${org}:${userId}`;
  useEffect(() => {
    let active = true;
    if (org && userId && cloud) void financeService.status(org).then(status => { if (active) setValue({ scope, state: status.state }); }).catch(() => {});
    return () => { active = false; };
  }, [org, userId, cloud, version, scope]);
  return cloud && value?.scope === scope ? value.state : null;
}
