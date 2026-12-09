import { describe, expect, it, vi } from 'vitest';
import { isAllowed, RATE_LIMITS } from './rate-limit.js';

/** @param {() => Promise<{ success: boolean, reason?: string }>} limit */
const fakeLimiter = (limit) => ({ limit: vi.fn(limit) });

describe('isAllowed', () => {
  it('laisse passer quand la limite n’est pas atteinte', async () => {
    const limiter = fakeLimiter(async () => ({ success: true }));
    await expect(isAllowed(limiter, 'ip:1')).resolves.toBe(true);
    expect(limiter.limit).toHaveBeenCalledWith('ip:1');
  });

  it('refuse quand la limite est atteinte', async () => {
    await expect(
      isAllowed(
        fakeLimiter(async () => ({ success: false })),
        'ip:1',
      ),
    ).resolves.toBe(false);
  });

  it('refuse quand Redis ne répond pas à temps (la bibliothèque laisserait passer)', async () => {
    await expect(
      isAllowed(
        fakeLimiter(async () => ({ success: true, reason: 'timeout' })),
        'ip:1',
      ),
    ).resolves.toBe(false);
  });

  it('refuse quand Redis renvoie une erreur', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      isAllowed(
        fakeLimiter(async () => {
          throw new Error('network');
        }),
        'ip:1',
      ),
    ).resolves.toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('RATE_LIMITS', () => {
  it('borne la connexion au panel par adresse IP et par e-mail', () => {
    expect(RATE_LIMITS.adminSignInIp).toEqual({ tokens: 5, window: '1 m' });
    expect(RATE_LIMITS.adminSignInEmail).toEqual({ tokens: 10, window: '15 m' });
  });
});
