import { describe, expect, it, vi } from 'vitest';
import { gatesEnabled, notificationPublicKey } from './gates.js';

describe('portes de la PWA', () => {
  it('actives par défaut, coupées par PWA_GATES=off, jamais sur la production Vercel', () => {
    expect(gatesEnabled({})).toBe(true);
    expect(gatesEnabled({ PWA_GATES: 'off' })).toBe(false);
    expect(gatesEnabled({ PWA_GATES: 'on' })).toBe(true);
    expect(gatesEnabled({ PWA_GATES: 'off', VERCEL_ENV: 'preview' })).toBe(false);
    expect(gatesEnabled({ PWA_GATES: 'off', VERCEL_ENV: 'production' })).toBe(true);
  });

  it('sans clé VAPID, la porte des notifications est sautée et l’oubli signalé une fois', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(notificationPublicKey({ VAPID_PUBLIC_KEY: 'BKey' })).toBe('BKey');
    expect(notificationPublicKey({})).toBeNull();
    expect(notificationPublicKey({ VAPID_PUBLIC_KEY: '' })).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
