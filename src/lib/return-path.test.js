import { describe, expect, it } from 'vitest';
import { safeReturnPath } from './return-path.js';

const token = 'a'.repeat(40) + '_-9';

describe('safeReturnPath', () => {
  it('accepte un lien d’ami de ce site', () => {
    expect(safeReturnPath(`/friends/${token}`)).toBe(`/friends/${token}`);
  });

  it('refuse toute autre adresse', () => {
    for (const value of [
      undefined,
      null,
      ['/friends/x'],
      '/island',
      `//evil.example/friends/${token}`,
      `https://evil.example/friends/${token}`,
      `/friends/${token}/../../admin`,
      `/friends/${token}?x=1`,
      `/friends/${token.slice(1)}`,
      `/friends/${token}a`,
      `/friends/${token.slice(1)}!`,
      ` /friends/${token}`,
    ]) {
      expect(safeReturnPath(value)).toBeNull();
    }
  });
});
