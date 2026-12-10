import { describe, expect, it } from 'vitest';
import { activeProviderId, isTestProviderAllowed, WebhookSignatureError } from './provider.js';
import { createTestProvider, signTestEvent, TEST_SIGNATURE_HEADER } from './test-provider.js';

const SECRET = 'test-secret-for-unit-tests-only-0123456789';
const event = {
  eventId: 'evt-1',
  providerRef: 'test_in_1',
  status: /** @type {const} */ ('succeeded'),
  amount: '102000',
  currency: 'CDF',
};

describe('fournisseur de test', () => {
  const provider = createTestProvider(SECRET);

  it('accepte une notification bien signée', () => {
    const { body, headers } = signTestEvent(event, SECRET);
    expect(provider.parseWebhook({ headers, body })).toMatchObject({
      eventId: 'evt-1',
      providerRef: 'test_in_1',
      status: 'succeeded',
      amount: 102_000n,
      currency: 'CDF',
    });
  });

  it('refuse une notification modifiée, mal signée ou trop ancienne', () => {
    const { body, headers } = signTestEvent(event, SECRET);
    expect(() => provider.parseWebhook({ headers, body: body.replace('102000', '999999') })).toThrow(
      WebhookSignatureError,
    );
    const forged = signTestEvent(event, 'another-secret-that-is-long-enough-123456');
    expect(() => provider.parseWebhook({ headers: forged.headers, body: forged.body })).toThrow(WebhookSignatureError);
    const old = signTestEvent(event, SECRET, new Date(Date.now() - 10 * 60_000));
    expect(() => provider.parseWebhook({ headers: old.headers, body: old.body })).toThrow(/tolerance/);
    expect(() => provider.parseWebhook({ headers: new Headers(), body })).toThrow(/signature/);
    const malformed = new Headers({ [TEST_SIGNATURE_HEADER]: 't=abc,v1=zz' });
    expect(() => provider.parseWebhook({ headers: malformed, body })).toThrow(WebhookSignatureError);
  });

  it('refuse un secret trop court', () => {
    expect(() => createTestProvider('short')).toThrow();
  });
});

describe('choix du fournisseur', () => {
  it('le fournisseur de test ne sert qu’aux parcours automatiques, jamais sur la production Vercel', () => {
    const env = { PAYMENT_PROVIDER: 'test', PAYMENTS_TEST_SECRET: SECRET, E2E_JOURNEY: '1' };
    expect(isTestProviderAllowed(env)).toBe(true);
    expect(activeProviderId(env)).toBe('test');
    expect(isTestProviderAllowed({ ...env, VERCEL_ENV: 'production' })).toBe(false);
    expect(activeProviderId({ ...env, VERCEL_ENV: 'production' })).toBeNull();
    expect(activeProviderId({ ...env, VERCEL_ENV: 'preview' })).toBe('test');
    // En développement (sans E2E_JOURNEY), les paiements ne sont jamais simulés.
    expect(activeProviderId({ PAYMENT_PROVIDER: 'test', PAYMENTS_TEST_SECRET: SECRET })).toBeNull();
  });

  it('sans fournisseur configuré, les paiements sont fermés', () => {
    expect(activeProviderId({})).toBeNull();
    expect(activeProviderId({ PAYMENT_PROVIDER: 'test', PAYMENTS_TEST_SECRET: 'short' })).toBeNull();
    expect(activeProviderId({ PAYMENT_PROVIDER: 'saspay' })).toBeNull();
  });
});
