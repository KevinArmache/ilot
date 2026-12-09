import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { Ratelimit } from '@upstash/ratelimit';
import { getRedis } from './redis.js';
import { isAllowed } from './rate-limit.js';

// Limitation de débit contre la vraie base Upstash du .env (une dizaine de commandes).
// Préfixe propre au test, clés supprimées à la fin.
const prefix = `ilot:test:rl:${randomUUID()}`;

afterAll(async () => {
  const redis = getRedis();
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length) await redis.del(...keys);
});

describe('limitation de débit Upstash', () => {
  it('bloque au-delà du nombre d’essais autorisés', async () => {
    const limiter = new Ratelimit({
      redis: getRedis(),
      limiter: Ratelimit.fixedWindow(2, '1 m'),
      prefix,
      analytics: false,
      ephemeralCache: false,
    });
    expect(await isAllowed(limiter, 'ip:test')).toBe(true);
    expect(await isAllowed(limiter, 'ip:test')).toBe(true);
    expect(await isAllowed(limiter, 'ip:test')).toBe(false);
    // Un autre identifiant garde son propre compteur
    expect(await isAllowed(limiter, 'ip:other')).toBe(true);
  });
});
