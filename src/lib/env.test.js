import { describe, expect, it } from 'vitest';
import { parseServerEnv } from './env.js';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@ep-example-pooler.neon.tech/db?sslmode=require',
  DIRECT_URL: 'postgresql://user:pass@ep-example.neon.tech/db?sslmode=require',
  BETTER_AUTH_SECRET: 'x'.repeat(44),
  BETTER_AUTH_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  UPSTASH_REDIS_REST_URL: 'https://example-12345.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'token',
  PIN_PEPPER: 'p'.repeat(44),
};

describe('parseServerEnv', () => {
  it('accepte une configuration complète', () => {
    expect(parseServerEnv(valid)).toMatchObject({
      NODE_ENV: 'development',
      UPSTASH_REDIS_REST_URL: 'https://example-12345.upstash.io',
    });
  });

  it('refuse un secret Better Auth trop court', () => {
    expect(() => parseServerEnv({ ...valid, BETTER_AUTH_SECRET: 'court' })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('liste toutes les variables manquantes', () => {
    expect(() => parseServerEnv({})).toThrow(/DATABASE_URL[\s\S]*BETTER_AUTH_SECRET[\s\S]*UPSTASH_REDIS_REST_TOKEN/);
  });

  it('refuse une base qui n’est pas PostgreSQL', () => {
    expect(() => parseServerEnv({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/);
  });

  it('paiements : fournisseur connu et secrets assez longs, ou rien', () => {
    expect(
      parseServerEnv({ ...valid, PAYMENT_PROVIDER: '', PAYMENTS_TEST_SECRET: '' }).PAYMENT_PROVIDER,
    ).toBeUndefined();
    expect(
      parseServerEnv({ ...valid, PAYMENT_PROVIDER: 'test', PAYMENTS_TEST_SECRET: 's'.repeat(43) }).PAYMENT_PROVIDER,
    ).toBe('test');
    expect(() => parseServerEnv({ ...valid, PAYMENT_PROVIDER: 'paypal' })).toThrow(/PAYMENT_PROVIDER/);
    expect(() => parseServerEnv({ ...valid, PAYMENTS_TEST_SECRET: 'court' })).toThrow(/PAYMENTS_TEST_SECRET/);
    expect(() => parseServerEnv({ ...valid, CRON_SECRET: 'court' })).toThrow(/CRON_SECRET/);
  });

  it('notifications push : clés VAPID bien formées, portes on ou off', () => {
    const keys = { VAPID_PUBLIC_KEY: `B${'a'.repeat(86)}`, VAPID_PRIVATE_KEY: 'k'.repeat(43) };
    expect(parseServerEnv({ ...valid, ...keys, PWA_GATES: 'off' })).toMatchObject({ PWA_GATES: 'off' });
    expect(parseServerEnv({ ...valid, VAPID_PUBLIC_KEY: '', PWA_GATES: '' }).VAPID_PUBLIC_KEY).toBeUndefined();
    expect(() => parseServerEnv({ ...valid, VAPID_PUBLIC_KEY: 'pas une clé' })).toThrow(/VAPID_PUBLIC_KEY/);
    expect(() => parseServerEnv({ ...valid, VAPID_SUBJECT: 'http://exemple.org' })).toThrow(/VAPID_SUBJECT/);
    expect(() => parseServerEnv({ ...valid, PWA_GATES: 'peut-être' })).toThrow(/PWA_GATES/);
  });

  it('lit les réglages SMTP, ignore les valeurs vides et refuse un serveur mal écrit', () => {
    expect(parseServerEnv({ ...valid, SMTP_HOST: '', SMTP_PORT: '', EMAIL_FROM: '' }).SMTP_HOST).toBeUndefined();
    expect(
      parseServerEnv({ ...valid, SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', SMTP_USER: 'bonjour@example.com' }),
    ).toMatchObject({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: 465, SMTP_USER: 'bonjour@example.com' });
    expect(() => parseServerEnv({ ...valid, SMTP_HOST: 'smtps://smtp.example.com' })).toThrow(/SMTP_HOST/);
    expect(() => parseServerEnv({ ...valid, SMTP_PORT: '99999' })).toThrow(/SMTP_PORT/);
  });

  it('exige un secret de code PIN assez long', () => {
    expect(() => parseServerEnv({ ...valid, PIN_PEPPER: 'court' })).toThrow(/PIN_PEPPER/);
  });

  it('refuse une URL Upstash qui n’est pas en https (le jeton passerait en clair)', () => {
    expect(() => parseServerEnv({ ...valid, UPSTASH_REDIS_REST_URL: 'http://example.upstash.io' })).toThrow(
      /UPSTASH_REDIS_REST_URL/,
    );
  });
});
