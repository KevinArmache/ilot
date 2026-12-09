import { describe, expect, it } from 'vitest';
import { ACCOUNT_KINDS, platformAccount, userAccount } from './accounts.js';
import { buildJournal, JOURNAL_KINDS, LedgerError } from './journal.js';

const available = userAccount(ACCOUNT_KINDS.USER_AVAILABLE, 'CDF', 'u1');
const locked = userAccount(ACCOUNT_KINDS.USER_LOCKED, 'CDF', 'u1');
const float = platformAccount(ACCOUNT_KINDS.PARTNER_FLOAT, 'CDF');

/**
 * @param {import('./journal.js').JournalLineInput[]} lines
 * @param {Partial<Parameters<typeof buildJournal>[0]>} [overrides]
 */
const build = (lines, overrides = {}) =>
  buildJournal({ kind: JOURNAL_KINDS.LOCK, idempotencyKey: 'key-1', lines, ...overrides });

describe('buildJournal', () => {
  it('accepte un journal équilibré et trie ses lignes par compte', () => {
    const journal = build([
      { account: locked, amount: 500n },
      { account: available, amount: -500n },
    ]);
    expect(journal.lines.map((line) => line.key)).toEqual(['user_available:CDF:u1', 'user_locked:CDF:u1']);
    expect(journal.payloadHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('donne la même empreinte quel que soit l’ordre des lignes ou les métadonnées', () => {
    const a = build(
      [
        { account: available, amount: -500n },
        { account: locked, amount: 500n },
      ],
      { metadata: { receivedAt: '2026-12-09T10:00:00Z' } },
    );
    const b = build(
      [
        { account: locked, amount: 500n },
        { account: available, amount: -500n },
      ],
      { metadata: { receivedAt: '2026-12-09T10:00:05Z' } },
    );
    expect(a.payloadHash).toBe(b.payloadHash);
  });

  it('change d’empreinte si un montant change', () => {
    const a = build([
      { account: available, amount: -500n },
      { account: locked, amount: 500n },
    ]);
    const b = build([
      { account: available, amount: -501n },
      { account: locked, amount: 501n },
    ]);
    expect(a.payloadHash).not.toBe(b.payloadHash);
  });

  it('rend les métadonnées stockables en JSON (BigInt en chaîne)', () => {
    const journal = build(
      [
        { account: available, amount: -1n },
        { account: locked, amount: 1n },
      ],
      { metadata: { fee: 2_000n, nested: { at: new Date('2026-12-09T00:00:00Z') } } },
    );
    expect(journal.metadata).toEqual({ fee: '2000', nested: { at: '2026-12-09T00:00:00.000Z' } });
  });

  it('accepte plusieurs monnaies si chacune fait 0', () => {
    const usd = userAccount(ACCOUNT_KINDS.USER_AVAILABLE, 'USD', 'u1');
    const usdFloat = platformAccount(ACCOUNT_KINDS.PARTNER_FLOAT, 'USD');
    expect(() =>
      build([
        { account: available, amount: 100n },
        { account: float, amount: -100n },
        { account: usd, amount: 5n },
        { account: usdFloat, amount: -5n },
      ]),
    ).not.toThrow();
  });

  it.each([
    ['déséquilibré', [{ amount: -500n }, { amount: 499n }], /unbalanced in CDF by -1/],
    ['à une seule ligne', [{ amount: 0n }], /at least two lines/],
    ['avec un montant nul', [{ amount: 0n }, { amount: 0n }], /must not be zero/],
    ['avec un nombre ordinaire', [{ amount: -5 }, { amount: 5 }], /must be BigInt/],
  ])('refuse un journal %s', (_label, amounts, error) => {
    const accounts = [available, locked];
    const lines = amounts.map(({ amount }, index) => ({
      account: accounts[index],
      amount: /** @type {any} */ (amount),
    }));
    expect(() => build(lines)).toThrow(error);
    expect(() => build(lines)).toThrow(LedgerError);
  });

  it('refuse un journal vide, une monnaie déséquilibrée parmi d’autres, un compte en double', () => {
    expect(() => build([])).toThrow(/at least two lines/);
    expect(() =>
      build([
        { account: available, amount: -1n },
        { account: float, amount: 1n },
        { account: userAccount(ACCOUNT_KINDS.USER_AVAILABLE, 'USD', 'u1'), amount: 1n },
        { account: platformAccount(ACCOUNT_KINDS.PARTNER_FLOAT, 'USD'), amount: -2n },
      ]),
    ).toThrow(/unbalanced in USD/);
    expect(() =>
      build([
        { account: available, amount: -1n },
        { account: available, amount: 1n },
      ]),
    ).toThrow(/appears twice/);
  });

  it('exige une clé d’idempotence et un type connu', () => {
    const lines = [
      { account: available, amount: -1n },
      { account: locked, amount: 1n },
    ];
    expect(() => build(lines, { idempotencyKey: '' })).toThrow(/idempotencyKey/);
    expect(() => build(lines, { kind: /** @type {any} */ ('GIFT') })).toThrow(/unknown journal kind/);
  });

  it('réserve le lien vers un journal annulé aux écritures inverses', () => {
    const lines = [
      { account: available, amount: -1n },
      { account: locked, amount: 1n },
    ];
    expect(() => build(lines, { kind: JOURNAL_KINDS.REVERSAL })).toThrow(/REVERSAL/);
    expect(() => build(lines, { reversesId: 'j1' })).toThrow(/REVERSAL/);
    expect(build(lines, { kind: JOURNAL_KINDS.REVERSAL, reversesId: 'j1' }).reversesId).toBe('j1');
  });
});
