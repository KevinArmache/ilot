// Client HTTP de SasPay (https://docs.saspay.me). Authentification « Authorization: Bearer »,
// réponses enveloppées { success, data, code }. Module pur (fetch injectable) pour les tests ;
// la clé n'apparaît jamais dans une erreur ni dans un journal.

export const SASPAY_API = /** @type {const} */ ({
  live: 'https://api.saspay.me/api/v1',
  sandbox: 'https://sandbox-api.saspay.me/api/v1',
});

const MAX_PAGES = 50;

export class SaspayError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string, ambiguous?: boolean }} details
   *   ambiguous : pas de réponse claire (réseau, délai, erreur 5xx), l'opération a peut-être eu lieu
   */
  constructor(message, { status = 0, code = '', ambiguous = false } = {}) {
    super(message);
    this.name = 'SaspayError';
    this.status = status;
    this.code = code;
    this.ambiguous = ambiguous;
  }
}

/**
 * Code et message d'erreur d'une réponse SasPay (formes rencontrées : error objet ou texte,
 * message, detail).
 *
 * @param {any} body
 * @returns {{ code: string, message: string }}
 */
function errorOf(body) {
  const error = body?.error;
  const code =
    (typeof error === 'object' && error ? error.code : undefined) ?? body?.error_code ?? body?.errorCode ?? '';
  const message =
    (typeof error === 'object' && error ? error.message : typeof error === 'string' ? error : undefined) ??
    body?.message ??
    body?.detail ??
    '';
  return { code: String(code).slice(0, 80), message: String(message).slice(0, 300) };
}

/**
 * @typedef {object} SaspayClient
 * @property {'live' | 'sandbox'} env
 * @property {(path: string, query?: Record<string, string>) => Promise<any>} get
 * @property {(path: string, query?: Record<string, string>) => Promise<any[]>} getAll
 *   toutes les pages d'une liste paginée ({ count, next, results })
 * @property {(path: string, body: unknown, options?: { idempotencyKey?: string }) => Promise<any>} post
 */

/**
 * @param {{
 *   env?: 'live' | 'sandbox',
 *   apiKey: string,
 *   fetch?: typeof fetch,
 *   timeoutMs?: number,
 * }} options
 * @returns {SaspayClient}
 */
export function createSaspayClient({ env = 'live', apiKey, fetch: fetchImpl = globalThis.fetch, timeoutMs = 20_000 }) {
  if (!apiKey) throw new Error('SASPAY_API_KEY is missing');
  const base = SASPAY_API[env];
  if (!base) throw new Error(`unknown SasPay environment: ${env}`);
  const origin = new URL(base).origin;

  /**
   * @param {'GET' | 'POST'} method
   * @param {URL} url
   * @param {{ body?: unknown, idempotencyKey?: string }} [options]
   */
  async function send(method, url, { body, idempotencyKey } = {}) {
    if (url.origin !== origin) throw new SaspayError('unexpected SasPay URL', { code: 'bad_url' });
    /** @type {Record<string, string>} */
    const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      throw new SaspayError(`SasPay unreachable (${name || 'network'})`, { code: 'network', ambiguous: true });
    }
    /** @type {any} */
    let parsed = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
    if (!response.ok || parsed?.success === false || parsed === null) {
      const { code, message } = errorOf(parsed);
      const ambiguous = response.status >= 500 || response.status === 408 || (response.ok && parsed === null);
      throw new SaspayError(
        `SasPay ${method} ${url.pathname} failed (${response.status})${message ? `: ${message}` : ''}`,
        {
          status: response.status,
          code: code || (parsed === null ? 'invalid_json' : `http_${response.status}`),
          ambiguous,
        },
      );
    }
    return parsed && typeof parsed === 'object' && 'data' in parsed ? parsed.data : parsed;
  }

  /**
   * @param {string} path
   * @param {Record<string, string>} [query]
   */
  function urlOf(path, query = {}) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    return url;
  }

  return {
    env,
    get: (path, query) => send('GET', urlOf(path, query)),
    post: (path, body, { idempotencyKey } = {}) => send('POST', urlOf(path), { body, idempotencyKey }),
    async getAll(path, query) {
      const rows = [];
      let url = urlOf(path, { page_size: '100', ...query });
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const data = await send('GET', url);
        if (Array.isArray(data)) return [...rows, ...data];
        if (!Array.isArray(data?.results)) throw new SaspayError('unexpected SasPay list', { code: 'invalid_list' });
        rows.push(...data.results);
        if (!data.next) return rows;
        url = new URL(String(data.next));
      }
      throw new SaspayError('too many SasPay pages', { code: 'too_many_pages' });
    },
  };
}
