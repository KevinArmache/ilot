import { describe, expect, it } from 'vitest';
import { networkFamily, operatorOfNumber, proposedNetwork } from './operators.js';

const CD = { code: 'CD', dialCode: '+243' };
const NETWORKS = [
  { code: 'afrimoney_cd', currencyCode: 'CDF' },
  { code: 'airtel_cd', currencyCode: 'CDF' },
  { code: 'airtel_cd_usd', currencyCode: 'USD' },
  { code: 'orange_cd', currencyCode: 'CDF' },
  { code: 'vodacom_cd', currencyCode: 'CDF' },
  { code: 'vodacom_cd_usd', currencyCode: 'USD' },
];

describe('operatorOfNumber', () => {
  it.each([
    ['+243812345678', 'vodacom'],
    ['+243822345678', 'vodacom'],
    ['+243972345678', 'airtel'],
    ['+243892345678', 'orange'],
    ['+243902345678', 'afrimoney'],
  ])('%s → %s', (number, family) => {
    expect(operatorOfNumber(number, CD)).toBe(family);
  });

  it('inconnu : préfixe absent, autre pays ou pays sans table', () => {
    expect(operatorOfNumber('+243702345678', CD)).toBeNull();
    expect(operatorOfNumber('+254712345678', CD)).toBeNull();
    expect(operatorOfNumber('+2250701020304', { code: 'CI', dialCode: '+225' })).toBeNull();
  });
});

describe('proposedNetwork', () => {
  it('prend l’opérateur du numéro plutôt qu’un ancien choix d’un autre opérateur', () => {
    expect(
      proposedNetwork(NETWORKS, { operator: 'vodacom', remembered: 'afrimoney_cd', accountCurrency: 'CDF' })?.code,
    ).toBe('vodacom_cd');
  });

  it('dans la monnaie du compte quand l’opérateur en propose deux', () => {
    expect(proposedNetwork(NETWORKS, { operator: 'vodacom', remembered: null, accountCurrency: 'USD' })?.code).toBe(
      'vodacom_cd_usd',
    );
  });

  it('garde le dernier choix s’il est du même opérateur', () => {
    expect(
      proposedNetwork(NETWORKS, { operator: 'airtel', remembered: 'airtel_cd', accountCurrency: 'USD' })?.code,
    ).toBe('airtel_cd');
  });

  it('opérateur inconnu : dernier choix, sinon le premier', () => {
    expect(proposedNetwork(NETWORKS, { operator: null, remembered: 'orange_cd', accountCurrency: 'CDF' })?.code).toBe(
      'orange_cd',
    );
    expect(proposedNetwork(NETWORKS, { operator: null, remembered: null, accountCurrency: 'CDF' })?.code).toBe(
      'afrimoney_cd',
    );
    expect(proposedNetwork([], { operator: 'vodacom', remembered: null, accountCurrency: 'CDF' })).toBeNull();
  });
});

describe('networkFamily', () => {
  it('ignore le pays et la monnaie', () => {
    expect(networkFamily('vodacom_cd_usd')).toBe('vodacom');
  });
});
