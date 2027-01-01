/** Längste Wartezeit auf eine einzelne Supabase-Antwort. */
const REQUEST_TIMEOUT_MS = 8_000;

const fetchWithTimeout: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
};

/** Gemeinsame Client-Optionen für alle Seitenaufrufe: Hängt die Datenbank,
 * soll die Seite nach wenigen Sekunden einen Fehler zeigen, statt bis zum
 * Function-Timeout zu warten. `retry: false`, weil supabase-js Lesezugriffe
 * bei 5xx sonst bis zu dreimal wiederholt und eine überlastete Datenbank so
 * mit der vierfachen Last am Boden hält (Ausfall vom 31.12.2026). */
export const SUPABASE_REQUEST_LIMITS = {
  db: { retry: false },
  global: { fetch: fetchWithTimeout },
};
