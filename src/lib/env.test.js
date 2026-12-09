import { describe, expect, it } from 'vitest';
import { parseServerEnv, parseWorkerEnv } from './env.js';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@ep-example-pooler.neon.tech/db?sslmode=require',
  DIRECT_URL: 'postgresql://user:pass@ep-example.neon.tech/db?sslmode=require',
  BETTER_AUTH_SECRET: 'x'.repeat(44),
  BETTER_AUTH_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  REDIS_URL: 'redis://localhost:6379',
};

describe('parseServerEnv', () => {
  it('accepte une configuration complète', () => {
    expect(parseServerEnv(valid)).toMatchObject({ NODE_ENV: 'development', REDIS_URL: 'redis://localhost:6379' });
  });

  it('accepte Redis en TLS (rediss://)', () => {
    expect(parseServerEnv({ ...valid, REDIS_URL: 'rediss://default:pw@example.upstash.io:6379' }).REDIS_URL).toMatch(
      /^rediss:/,
    );
  });

  it('refuse un secret Better Auth trop court', () => {
    expect(() => parseServerEnv({ ...valid, BETTER_AUTH_SECRET: 'court' })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('liste toutes les variables manquantes', () => {
    expect(() => parseServerEnv({})).toThrow(/DATABASE_URL[\s\S]*BETTER_AUTH_SECRET/);
  });

  it('refuse une base qui n’est pas PostgreSQL', () => {
    expect(() => parseServerEnv({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/);
  });
});

describe('parseWorkerEnv', () => {
  it('ne demande que la base et Redis', () => {
    const env = parseWorkerEnv({ DATABASE_URL: valid.DATABASE_URL, REDIS_URL: valid.REDIS_URL });
    expect(env).toEqual({ NODE_ENV: 'development', DATABASE_URL: valid.DATABASE_URL, REDIS_URL: valid.REDIS_URL });
  });
});
