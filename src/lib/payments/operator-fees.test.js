import { describe, expect, it } from 'vitest';
import { estimateOperatorFee } from './operator-fees.js';

const USD = { code: 'USD', decimals: 2 };
const XOF = { code: 'XOF', decimals: 0 };

// Paliers tels que SasPay les renvoie (GET /pricing/my-rates/, décembre 2026).
const orangeCdUsd = [
  {
    min_fee: 0.06,
    min_fee_basis_amount: 1,
    min_amount: 1,
    max_amount: 25000,
    currency: 'USD',
    percent: 4.7,
    fixed: 0,
    floor_amount: null,
    cap_amount: null,
    fee_charge_mode: 'ADD_ON',
  },
];
const orangeCi = [
  {
    min_amount: '0.00',
    max_amount: '500000.00',
    currency: 'XOF',
    percent: '2.500',
    fixed: '0.00',
    floor_amount: '50.00',
    cap_amount: null,
    fee_charge_mode: 'ADD_ON',
  },
];

describe('estimateOperatorFee', () => {
  it('pourcentage arrondi au-dessus', () => {
    // 10,20 $ × 4,7 % = 0,4794 $ → 0,48 $
    expect(estimateOperatorFee(orangeCdUsd, 1_020n, USD)).toBe(48n);
  });

  it('frais minimum', () => {
    // 1,00 $ × 4,7 % = 0,047 $ → 0,05 $, relevé au minimum de 0,06 $
    expect(estimateOperatorFee(orangeCdUsd, 100n, USD)).toBe(6n);
  });

  it('plancher et textes décimaux', () => {
    expect(estimateOperatorFee(orangeCi, 1_000n, XOF)).toBe(50n);
    expect(estimateOperatorFee(orangeCi, 2_500n, XOF)).toBe(63n);
  });

  it('plafond', () => {
    expect(estimateOperatorFee([{ ...orangeCi[0], cap_amount: '5000.00' }], 400_000n, XOF)).toBe(5_000n);
  });

  it('rien hors des paliers, dans une autre monnaie ou quand le marchand paie', () => {
    expect(estimateOperatorFee(orangeCdUsd, 3_000_000n, USD)).toBeNull();
    expect(estimateOperatorFee(orangeCdUsd, 1_000n, XOF)).toBeNull();
    expect(estimateOperatorFee([{ ...orangeCi[0], fee_charge_mode: 'DEDUCTED' }], 2_500n, XOF)).toBeNull();
    expect(estimateOperatorFee('[]', 2_500n, XOF)).toBeNull();
    expect(estimateOperatorFee([], 2_500n, XOF)).toBeNull();
  });
});
