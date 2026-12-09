import { describe, expect, it } from 'vitest';
import { canAccessAdmin, ROLES } from './access.js';

describe('canAccessAdmin', () => {
  it('ouvre le panel à un administrateur actif', () => {
    expect(canAccessAdmin({ role: ROLES.ADMIN, banned: false })).toBe(true);
    expect(canAccessAdmin({ role: ROLES.ADMIN, banned: null })).toBe(true);
  });

  it('refuse un joueur (rôle user)', () => {
    expect(canAccessAdmin({ role: ROLES.USER, banned: false })).toBe(false);
  });

  it('refuse un administrateur suspendu', () => {
    expect(canAccessAdmin({ role: ROLES.ADMIN, banned: true })).toBe(false);
  });

  it('refuse un compte sans rôle ou une absence de compte', () => {
    expect(canAccessAdmin({ role: null })).toBe(false);
    expect(canAccessAdmin(null)).toBe(false);
    expect(canAccessAdmin(undefined)).toBe(false);
  });

  it('ne reconnaît pas de variantes du rôle admin', () => {
    expect(canAccessAdmin({ role: 'Admin' })).toBe(false);
    expect(canAccessAdmin({ role: 'admin,user' })).toBe(false);
  });
});
