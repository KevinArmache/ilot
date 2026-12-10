import { describe, expect, it } from 'vitest';
import { paymentSummaryLines } from './summary.js';

const USD = { code: 'USD', symbol: '$', decimals: 2, rate: 1_000_000n };
const CDF = { code: 'CDF', symbol: 'FC', decimals: 0, rate: 2_000_000_000n };
const copy = {
  pays: 'Tu paies',
  credited: 'Arrive sur ton île',
  debited: 'Retiré de ton solde',
  sent: 'Envoyé',
  fee: 'Frais (2 %)',
  rate: 'Taux du jour',
};

// Intl utilise des espaces insécables fines (U+202F) ou normales selon la langue.
const normalize = (/** @type {string} */ text) => text.replace(/[  ]/g, ' ');
const lines = (/** @type {Parameters<typeof paymentSummaryLines>[0]} */ input) =>
  paymentSummaryLines(input, copy).map(({ label, value, strong }) => [label, normalize(value), strong]);

describe('paymentSummaryLines', () => {
  it('dépôt dans la monnaie du compte : pas de taux', () => {
    expect(
      lines({
        kind: 'DEPOSIT',
        fee: 200n,
        providerAmount: 10_200n,
        ledgerAmount: 10_000n,
        account: CDF,
        pay: null,
        payAmount: 10_200n,
        locale: 'fr',
      }),
    ).toEqual([
      ['Tu paies', '10 200 FC', true],
      ['Frais (2 %)', '200 FC', false],
      ['Arrive sur ton île', '10 000 FC', true],
    ]);
  });

  it('compte en dollars payé en francs : montant payé en FC et taux du jour', () => {
    expect(
      lines({
        kind: 'DEPOSIT',
        fee: 20n,
        providerAmount: 1_020n,
        ledgerAmount: 1_000n,
        account: USD,
        pay: CDF,
        payAmount: 20_400n,
        locale: 'fr',
      }),
    ).toEqual([
      ['Tu paies', '20 400 FC', true],
      ['Taux du jour', '1,00 $ = 2 000 FC', false],
      ['Frais (2 %)', '0,20 $', false],
      ['Arrive sur ton île', '10,00 $', true],
    ]);
  });

  it('retrait d’un compte en dollars envoyé en francs', () => {
    expect(
      lines({
        kind: 'WITHDRAWAL',
        fee: 10n,
        providerAmount: 500n,
        ledgerAmount: 510n,
        account: USD,
        pay: CDF,
        payAmount: 10_000n,
        locale: 'en',
      }),
    ).toEqual([
      ['Retiré de ton solde', '$5.10', true],
      ['Frais (2 %)', '$0.10', false],
      ['Taux du jour', '$1.00 = 2,000 FC', false],
      ['Envoyé', '10,000 FC', true],
    ]);
  });

  it('frais estimés de l’opérateur, dans la monnaie payée', () => {
    const result = paymentSummaryLines(
      {
        kind: 'DEPOSIT',
        fee: 20n,
        providerAmount: 1_020n,
        ledgerAmount: 1_000n,
        account: USD,
        pay: CDF,
        payAmount: 20_400n,
        operatorFee: 959n,
        locale: 'fr',
      },
      { ...copy, operatorFee: 'Frais de l’opérateur' },
    );
    expect(result.map(({ label, value }) => [label, normalize(value)]).slice(0, 2)).toEqual([
      ['Tu paies', '20 400 FC'],
      ['Frais de l’opérateur', '≈ 959 FC'],
    ]);
  });

  it('une monnaie payée identique à celle du compte ne montre pas de taux', () => {
    const result = lines({
      kind: 'DEPOSIT',
      fee: 20n,
      providerAmount: 1_020n,
      ledgerAmount: 1_000n,
      account: USD,
      pay: USD,
      payAmount: 1_020n,
      locale: 'fr',
    });
    expect(result.map(([label]) => label)).toEqual(['Tu paies', 'Frais (2 %)', 'Arrive sur ton île']);
  });
  it('une troisième monnaie d’affichage ajoute son équivalent, jamais une monnaie déjà montrée', () => {
    const XOF = { code: 'XOF', symbol: 'FCFA', decimals: 0, rate: 600_000_000n };
    const base = {
      kind: /** @type {const} */ ('DEPOSIT'),
      fee: 200n,
      providerAmount: 10_200n,
      ledgerAmount: 10_000n,
      account: CDF,
      pay: null,
      payAmount: 10_200n,
      locale: /** @type {const} */ ('fr'),
    };
    const withCopy = { ...copy, equivalent: 'Soit environ' };
    const shown = (/** @type {Parameters<typeof paymentSummaryLines>[0]} */ input) =>
      paymentSummaryLines(input, withCopy).map(({ label, value }) => [label, normalize(value)]);
    // 10 000 FC = 5 $ = 3 000 FCFA
    expect(shown({ ...base, display: XOF }).at(-1)).toEqual(['Soit environ', '3 000 FCFA']);
    expect(shown({ ...base, display: CDF }).map(([label]) => label)).not.toContain('Soit environ');
    expect(
      shown({ ...base, account: USD, ledgerAmount: 500n, fee: 10n, providerAmount: 510n, pay: CDF, display: CDF }).map(
        ([label]) => label,
      ),
    ).not.toContain('Soit environ');
  });
});
