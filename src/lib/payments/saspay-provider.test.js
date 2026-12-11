import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { SaspayError } from '../saspay/client.js';
import {
  activeProviderId,
  ProviderRequestError,
  WebhookNotConfiguredError,
  WebhookSignatureError,
} from './provider.js';
import { createSaspayProvider, saspayAmount } from './saspay-provider.js';

const SECRET = 'whsec_0123456789abcdef0123456789abcdef';
const NOW = new Date('2026-12-10T12:00:00Z');

/** @param {Partial<import('../saspay/client.js').SaspayClient>} [overrides] */
function fakeClient(overrides = {}) {
  return {
    env: /** @type {const} */ ('live'),
    get: vi.fn(async () => ({})),
    getAll: vi.fn(async () => []),
    post: vi.fn(async () => ({ id: 'txn_1', status: 'PENDING', checkout_url: '' })),
    ...overrides,
  };
}

/** @type {import('./provider.js').PaymentRequest} */
const request = {
  paymentId: '7d3f7c1e-1111-4222-8333-444455556666',
  amount: 20_400n,
  currency: 'CDF',
  decimals: 0,
  phoneNumber: '+243812345678',
  network: { code: 'orange_cd', providerCountry: 'CD' },
  countryCode: 'CD',
  customer: { email: 'joueur@example.com', legalName: 'Mbuyi Kalala Tshibanda' },
};

/**
 * @param {string} body
 * @param {{ secret?: string, at?: Date }} [options]
 */
function signed(body, { secret = SECRET, at = NOW } = {}) {
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return new Headers({ 'x-webhook-signature': signature, 'x-webhook-timestamp': timestamp });
}

const success = JSON.stringify({
  event: 'transaction.success',
  data: {
    id: 'txn_1',
    reference: 'SP-1',
    type: 'PAIEMENT',
    status: 'SUCCESS',
    amount: '20400.00',
    fee: '959.00',
    charged: '21359.00',
    currency: 'CDF',
    country: 'CD',
    network: 'orange_cd',
  },
});

describe('saspayAmount', () => {
  it('écrit les montants avec au moins deux décimales', () => {
    expect(saspayAmount(20_400n, 0)).toBe('20400.00');
    expect(saspayAmount(1_020n, 2)).toBe('10.20');
    expect(saspayAmount(5n, 2)).toBe('0.05');
  });
});

describe('fournisseur SasPay', () => {
  it('dépôt : softpay avec l’opérateur, le client et la clé d’idempotence', async () => {
    const client = fakeClient({
      post: vi.fn(async () => ({ id: 'txn_1', status: 'PENDING', checkout_url: 'https://pay.wave.com/c/abc' })),
    });
    const provider = createSaspayProvider({ client, webhookSecret: SECRET });
    await expect(provider.createCollection({ ...request, otp: '123456' })).resolves.toEqual({
      providerRef: 'txn_1',
      checkoutUrl: 'https://pay.wave.com/c/abc',
    });
    expect(client.post).toHaveBeenCalledWith(
      '/payments/softpay/',
      {
        amount: '20400.00',
        currency: 'CDF',
        country: 'CD',
        network: 'orange_cd',
        customer: {
          email: 'joueur@example.com',
          first_name: 'Mbuyi',
          last_name: 'Kalala Tshibanda',
          phone: '+243812345678',
        },
        description: 'Îlot',
        metadata: { paymentId: request.paymentId },
        fee_charge_mode: 'ADD_ON',
        otp: '123456',
      },
      { idempotencyKey: request.paymentId },
    );
  });

  it('dépôt sans page de l’opérateur, réseau en dollars de la RDC', async () => {
    const client = fakeClient();
    const provider = createSaspayProvider({ client, webhookSecret: SECRET });
    const usd = {
      ...request,
      amount: 1_020n,
      currency: 'USD',
      decimals: 2,
      network: { code: 'orange_cd_usd', providerCountry: 'XC' },
    };
    await expect(provider.createCollection(usd)).resolves.toEqual({ providerRef: 'txn_1', checkoutUrl: null });
    expect(client.post).toHaveBeenCalledWith(
      '/payments/softpay/',
      expect.objectContaining({ amount: '10.20', currency: 'USD', country: 'XC', network: 'orange_cd_usd' }),
      { idempotencyKey: request.paymentId },
    );
  });

  it('retrait : payouts/initialize vers le numéro du joueur', async () => {
    const client = fakeClient({ post: vi.fn(async () => ({ message: 'ok', id: 'txn_out' })) });
    const provider = createSaspayProvider({ client, webhookSecret: SECRET, payouts: true });
    expect(provider.supportsPayouts).toBe(true);
    await expect(provider.createPayout(request)).resolves.toEqual({ providerRef: 'txn_out' });
    expect(client.post).toHaveBeenCalledWith(
      '/payouts/initialize/',
      expect.objectContaining({
        amount: '20400.00',
        country: 'CD',
        method: 'orange_cd',
        recipient: { msisdn: '+243812345678' },
        metadata: { paymentId: request.paymentId },
      }),
      { idempotencyKey: request.paymentId },
    );
  });

  it('un refus clair n’est pas ambigu ; une coupure, un 409 ou un 429 le sont', async () => {
    /** @param {SaspayError} error */
    const failing = (error) =>
      createSaspayProvider({
        client: fakeClient({
          post: vi.fn(async () => {
            throw error;
          }),
        }),
        webhookSecret: SECRET,
      });
    const refused = failing(new SaspayError('otp', { status: 422, code: 'prepayment_otp_missing' }));
    await expect(refused.createCollection(request)).rejects.toMatchObject({
      name: 'ProviderRequestError',
      code: 'prepayment_otp_missing',
      ambiguous: false,
    });
    for (const error of [
      new SaspayError('down', { code: 'network', ambiguous: true }),
      new SaspayError('busy', { status: 409, code: 'conflict' }),
      new SaspayError('slow down', { status: 429, code: 'http_429' }),
    ]) {
      await expect(failing(error).createPayout(request)).rejects.toMatchObject({ ambiguous: true });
    }
    const noId = createSaspayProvider({ client: fakeClient({ post: vi.fn(async () => ({})) }), webhookSecret: SECRET });
    await expect(noId.createCollection(request)).rejects.toBeInstanceOf(ProviderRequestError);
    await expect(noId.createCollection({ ...request, network: null })).rejects.toMatchObject({
      code: 'network_required',
    });
  });

  it('statut : verify du dépôt ou du retrait', async () => {
    const client = fakeClient({
      get: vi.fn(async () => ({ id: 'txn_1', status: 'SUCCESS', requested_amount: '20400.00', currency: 'CDF' })),
    });
    const provider = createSaspayProvider({ client, webhookSecret: SECRET });
    await expect(provider.getStatus({ providerRef: 'txn_1', kind: 'DEPOSIT' })).resolves.toEqual({
      status: 'succeeded',
      amount: '20400.00',
      currency: 'CDF',
    });
    expect(client.get).toHaveBeenCalledWith('/payments/txn_1/verify/');
    await provider.getStatus({ providerRef: 'txn/2', kind: 'WITHDRAWAL' });
    expect(client.get).toHaveBeenLastCalledWith('/payouts/txn%2F2/verify/');

    const silent = createSaspayProvider({
      client: fakeClient({
        get: vi.fn(async () => {
          throw new SaspayError('down', { ambiguous: true });
        }),
      }),
      webhookSecret: SECRET,
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(silent.getStatus({ providerRef: 'txn_1', kind: 'DEPOSIT' })).resolves.toBeNull();
  });

  it('notification signée : réussite, échec, annulation', () => {
    const provider = createSaspayProvider({ client: fakeClient(), webhookSecret: SECRET });
    expect(provider.parseWebhook({ headers: signed(success), body: success, now: NOW })).toMatchObject({
      eventId: 'txn_1:transaction.success',
      providerRef: 'txn_1',
      status: 'succeeded',
      amount: '20400.00',
      currency: 'CDF',
    });
    const cancelled = success.replace('transaction.success', 'transaction.cancelled');
    expect(provider.parseWebhook({ headers: signed(cancelled), body: cancelled, now: NOW })).toMatchObject({
      eventId: 'txn_1:transaction.cancelled',
      status: 'failed',
      reason: 'saspay_cancelled',
    });
  });

  it('notification sans paiement (essai, règlement) : acceptée sans effet', () => {
    const provider = createSaspayProvider({ client: fakeClient(), webhookSecret: SECRET });
    const ping = JSON.stringify({ event: 'webhook.test', data: {} });
    expect(provider.parseWebhook({ headers: signed(ping), body: ping, now: NOW })).toBeNull();
  });

  it('refuse une signature fausse, absente ou trop vieille', () => {
    const provider = createSaspayProvider({ client: fakeClient(), webhookSecret: SECRET });
    const forged = success.replace('20400.00', '99999.00');
    expect(() => provider.parseWebhook({ headers: signed(success), body: forged, now: NOW })).toThrow(
      WebhookSignatureError,
    );
    expect(() =>
      provider.parseWebhook({
        headers: signed(success, { secret: 'another-secret-0123456789' }),
        body: success,
        now: NOW,
      }),
    ).toThrow(/mismatch/);
    const old = new Date(NOW.getTime() - 6 * 60_000);
    expect(() => provider.parseWebhook({ headers: signed(success, { at: old }), body: success, now: NOW })).toThrow(
      /tolerance/,
    );
    expect(() => provider.parseWebhook({ headers: new Headers(), body: success, now: NOW })).toThrow(/signature/);
  });

  it('s’active dès que sa clé est là ; sans secret, aucune notification n’est appliquée', () => {
    const env = { PAYMENT_PROVIDER: 'saspay', SASPAY_API_KEY: 'sk_live_x', SASPAY_WEBHOOK_SECRET: SECRET };
    expect(activeProviderId(env)).toBe('saspay');
    expect(activeProviderId({ SASPAY_API_KEY: 'sk_live_x' })).toBe('saspay');
    expect(activeProviderId({ ...env, SASPAY_WEBHOOK_SECRET: '' })).toBe('saspay');
    expect(activeProviderId({ ...env, SASPAY_API_KEY: '' })).toBeNull();
    expect(activeProviderId({ ...env, PAYMENT_PROVIDER: 'test' })).toBeNull();
    const unsigned = createSaspayProvider({ client: fakeClient() });
    expect(() => unsigned.parseWebhook({ headers: signed(success), body: success, now: NOW })).toThrow(
      WebhookNotConfiguredError,
    );
  });

  it('dépôt sur la page SasPay : session sans opérateur, retour vers le paiement d’Îlot', async () => {
    const client = fakeClient({
      post: vi.fn(async () => ({ id: 'cs_1', status: 'PENDING', checkout_url: 'https://pay.saspay.me/checkout/abc' })),
    });
    const provider = createSaspayProvider({
      client,
      webhookSecret: SECRET,
      returnUrl: (id) => `https://ilot.example/payments/${id}`,
    });
    expect(provider.hostedCollection).toBe(true);
    expect(createSaspayProvider({ client }).hostedCollection).toBe(false);
    const expiresAt = new Date('2026-12-10T12:30:00Z');
    await expect(provider.createCollection({ ...request, network: null, expiresAt })).resolves.toEqual({
      providerRef: 'checkout:cs_1',
      checkoutUrl: 'https://pay.saspay.me/checkout/abc',
    });
    expect(client.post).toHaveBeenCalledWith('/checkout-sessions/', {
      amount: '20400.00',
      currency: 'CDF',
      country: 'CD',
      customer_email: 'joueur@example.com',
      customer_name: 'Mbuyi Kalala Tshibanda',
      customer_phone: '+243812345678',
      description: 'Îlot',
      return_url: `https://ilot.example/payments/${request.paymentId}`,
      metadata: { paymentId: request.paymentId },
      fee_charge_mode: 'ADD_ON',
      expires_at: '2026-12-10T12:30:00.000Z',
    });
    // Avec un opérateur choisi dans Îlot, le dépôt reste un softpay.
    await provider.createCollection(request);
    expect(client.post).toHaveBeenLastCalledWith('/payments/softpay/', expect.anything(), expect.anything());
  });

  it('session sans page lisible : pas de réponse claire, on en redemandera une', async () => {
    const provider = createSaspayProvider({
      client: fakeClient({ post: vi.fn(async () => ({ id: 'cs_2', checkout_url: 'http://pay.example/x' })) }),
      returnUrl: () => 'https://ilot.example/payments/x',
    });
    await expect(provider.createCollection({ ...request, network: null })).rejects.toMatchObject({
      ambiguous: true,
      code: 'invalid_response',
    });
  });

  it('statut d’une session : payée, expirée, annulée, en attente', async () => {
    /** @type {Record<string, unknown>} */
    let session = { id: 'cs_1', status: 'PAID', amount: '20400.00', currency: 'CDF' };
    const client = fakeClient({ get: vi.fn(async () => session) });
    const provider = createSaspayProvider({ client, returnUrl: () => 'https://ilot.example/payments/x' });
    await expect(provider.getStatus({ providerRef: 'checkout:cs_1', kind: 'DEPOSIT' })).resolves.toEqual({
      status: 'succeeded',
      amount: '20400.00',
      currency: 'CDF',
    });
    expect(client.get).toHaveBeenCalledWith('/checkout-sessions/cs_1/');
    for (const [status, expected] of [
      ['EXPIRED', 'failed'],
      ['CANCELLED', 'failed'],
      ['PENDING', 'pending'],
    ]) {
      session = { ...session, status };
      await expect(provider.getStatus({ providerRef: 'checkout:cs_1', kind: 'DEPOSIT' })).resolves.toMatchObject({
        status: expected,
      });
    }
  });

  it('notification d’un dépôt payé sur la page : l’identifiant Îlot vient des métadonnées', () => {
    const provider = createSaspayProvider({ client: fakeClient(), webhookSecret: SECRET });
    const paymentId = '7d3f7c1e-1111-4222-8333-444455556666';
    const paid = JSON.stringify({
      event: 'transaction.success',
      data: { id: 'txn_9', amount: '20400.00', currency: 'CDF', metadata: { paymentId } },
    });
    expect(provider.parseWebhook({ headers: signed(paid), body: paid, now: NOW })).toMatchObject({
      providerRef: 'txn_9',
      paymentId,
    });
    const odd = paid.replace(paymentId, 'pas-un-identifiant');
    expect(provider.parseWebhook({ headers: signed(odd), body: odd, now: NOW })).not.toHaveProperty('paymentId');
  });
});
