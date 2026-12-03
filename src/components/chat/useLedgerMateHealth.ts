import { useCallback, useEffect, useRef, useState } from "react";
import { checkLedgerMateHealth, type LedgerMateAiHealth } from "../../services/ledgerMateAiService";

/** Health is independent of chat storage and ignores late checks from an earlier identity. */
export function useLedgerMateHealth(userId: string, organizationId: string) {
  const [health, setHealth] = useState<LedgerMateAiHealth | null>(null);
  const [checking, setChecking] = useState(true);
  const request = useRef(0);
  const refreshHealth = useCallback(async () => {
    const current = ++request.current;
    setChecking(true);
    try {
      const next = await checkLedgerMateHealth();
      if (current === request.current) setHealth(next);
    } catch {
      if (current === request.current) setHealth({ status: "offline", model: "openai/gpt-oss-20b", provider: "Groq" });
    } finally {
      if (current === request.current) setChecking(false);
    }
  }, []);
  const invalidate = useCallback(() => { ++request.current; }, []);
  useEffect(() => {
    setHealth(null);
    void refreshHealth();
    return invalidate;
  }, [userId, organizationId, refreshHealth, invalidate]);
  return { health, setHealth, checking, refreshHealth };
}
