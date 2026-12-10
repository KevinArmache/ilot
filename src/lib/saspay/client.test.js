import { describe, expect, it, vi } from 'vitest';
import { createSaspayClient, SaspayError } from './client.js';

const KEY = 'sk_test_0123456789abcdefghijklmnop';

/**
 * @param {number} status
 * @param {unknown} body
 */
function reply(status, body) {
  return new Response(body === undefined ? 'not json' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('client SasPay', () => {
  it('envoie la clé et la clé d’idempotence, rend data', async () => {
    const fetch = vi.fn(async () => reply(201, { success: true, code: 201, data: { id: 'pay_1', status: 'PENDING' } }));
    const client = createSaspayClient({ env: 'sandbox', apiKey: KEY, fetch });
    await expect(client.post('/payments/softpay/', { amount: '2500.00' }, { idempotencyKey: 'abc' })).resolves.toEqual({
      id: 'pay_1',
      status: 'PENDING',
    });
    const [url, init] = /** @type {any} */ (fetch.mock.calls[0]);
    expect(String(url)).toBe('https://sandbox-api.saspay.me/api/v1/payments/softpay/');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${KEY}`, 'Idempotency-Key': 'abc' });
    expect(JSON.parse(init.body)).toEqual({ amount: '2500.00' });
  });

  it('suit les pages d’une liste, sans quitter SasPay', async () => {
    const pages = [
      { count: 3, next: 'https://api.saspay.me/api/v1/exchange-rates/?page=2&to_currency=USD', results: [1, 2] },
      { count: 3, next: null, results: [3] },
    ];
    const fetch = vi.fn(async () => reply(200, { success: true, data: pages.shift() }));
    const client = createSaspayClient({ apiKey: KEY, fetch });
    await expect(client.getAll('/exchange-rates/', { to_currency: 'USD' })).resolves.toEqual([1, 2, 3]);
    expect(String(/** @type {any} */ (fetch.mock.calls[0])[0])).toContain('page_size=100');

    const evil = vi.fn(async () =>
      reply(200, { success: true, data: { next: 'https://evil.example/steal', results: [1] } }),
    );
    await expect(createSaspayClient({ apiKey: KEY, fetch: evil }).getAll('/countries/')).rejects.toMatchObject({
      code: 'bad_url',
    });
  });

  it('distingue un refus clair d’une réponse incertaine', async () => {
    const refused = createSaspayClient({
      apiKey: KEY,
      fetch: async () =>
        reply(400, { success: false, error: { code: 'currency_country_mismatch', message: 'Currency mismatch' } }),
    });
    const error = await refused.post('/payouts/initialize/', {}).catch((caught) => caught);
    expect(error).toBeInstanceOf(SaspayError);
    expect(error).toMatchObject({ status: 400, code: 'currency_country_mismatch', ambiguous: false });

    const down = createSaspayClient({ apiKey: KEY, fetch: async () => reply(502, undefined) });
    await expect(down.get('/payments/x/verify/')).rejects.toMatchObject({ status: 502, ambiguous: true });

    const offline = createSaspayClient({
      apiKey: KEY,
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    const network = await offline.get('/countries/').catch((caught) => caught);
    expect(network).toMatchObject({ code: 'network', ambiguous: true });
    // La clé n'apparaît jamais dans un message d'erreur.
    for (const caught of [error, network]) expect(String(caught.message)).not.toContain(KEY);
  });

  it('refuse de démarrer sans clé ou avec un environnement inconnu', () => {
    expect(() => createSaspayClient({ apiKey: '' })).toThrow(/SASPAY_API_KEY/);
    expect(() => createSaspayClient({ apiKey: KEY, env: /** @type {any} */ ('prod') })).toThrow(/environment/);
  });
});
