import { useCallback, useEffect, useRef, useState } from "react";
import { ENDPOINTS, fetchEndpoint, getToken, setToken, type EndpointKey, type Slot } from "./api";

export const REFRESH_MS = 15_000;
const KEYS = Object.keys(ENDPOINTS) as EndpointKey[];

export type Dashboard = { [K in EndpointKey]: Slot<K> };

const empty = (): Dashboard =>
  Object.fromEntries(KEYS.map((k) => [k, { last: null, receivedAt: null, failure: null, loading: true }])) as unknown as Dashboard;

const PROTECTED = KEYS.filter((k) => k !== "health");
const cleared = { last: null, receivedAt: null, failure: null, loading: false };

/**
 * Busca os endpoints em paralelo a cada 15 s; mantem o ultimo dado valido e registra a falha.
 * Sem token (ou com token recusado): NENHUMA consulta protegida e feita (so o health publico) e os
 * dados anteriores sao apagados da memoria ate um novo token ser informado.
 */
export function useDashboard() {
  const [state, setState] = useState<Dashboard>(empty);
  const [now, setNow] = useState(() => Date.now());
  const [nextAt, setNextAt] = useState(() => Date.now() + REFRESH_MS);
  const [needsToken, setNeedsToken] = useState(() => !getToken());
  const [rejected, setRejected] = useState(false);
  const busy = useRef(false);
  const locked = useRef(needsToken);

  const lock = useCallback((wasRejected: boolean) => {
    locked.current = true;
    setToken(null);
    setRejected(wasRejected);
    setNeedsToken(true);
    setState((s) => ({ ...s, ...Object.fromEntries(PROTECTED.map((k) => [k, cleared])) }) as Dashboard);
  }, []);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const keys = locked.current ? (["health"] as EndpointKey[]) : KEYS;
    setState((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, { ...s[k], loading: true }])) }) as Dashboard);
    const results = await Promise.all(keys.map((k) => fetchEndpoint(k)));
    const at = Date.now();
    if (keys.some((k, i) => k !== "health" && !results[i]!.ok && (results[i] as { failure: string }).failure === "auth")) {
      busy.current = false;
      lock(true);
      return;
    }
    setState((s) => {
      const next = { ...s } as Record<EndpointKey, Slot<EndpointKey>>;
      keys.forEach((k, i) => {
        const r = results[i]!;
        next[k] = r.ok ? { last: r.data, receivedAt: at, failure: null, loading: false } : { ...s[k], failure: r.failure, loading: false };
      });
      return next as unknown as Dashboard;
    });
    setNextAt(Date.now() + REFRESH_MS);
    busy.current = false;
  }, [lock]);

  /** Novo token informado na tela de entrada: libera as consultas e atualiza ja. */
  const unlock = useCallback(() => {
    locked.current = false;
    setNeedsToken(false);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [refresh]);

  return { state, now, nextAt, refresh, needsToken, rejected, unlock };
}

/** Idade do dado da fonte somada ao tempo desde que a resposta chegou ao navegador. */
export function liveAge(ageSeconds: number | null | undefined, receivedAt: number | null, now: number): number | null {
  if (ageSeconds === null || ageSeconds === undefined || receivedAt === null) return null;
  return ageSeconds + Math.max(0, Math.floor((now - receivedAt) / 1000));
}
