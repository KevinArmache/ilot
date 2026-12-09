import { describe, expect, it } from 'vitest';
import {
  addDays,
  checkLockDate,
  daysBetween,
  isCalendarDate,
  isValidTimeZone,
  localDate,
  lockDateRange,
  startOfLocalDay,
} from './dates.js';

const rules = { minDays: 1, maxDays: 1825 };

describe('dates du calendrier', () => {
  it('reconnaît les vraies dates seulement', () => {
    expect(isCalendarDate('2027-03-01')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2027-02-31')).toBe(false);
    expect(isCalendarDate('2027-13-01')).toBe(false);
    expect(isCalendarDate('2027-3-1')).toBe(false);
    expect(isCalendarDate('01/03/2027')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
    expect(isCalendarDate(null)).toBe(false);
  });

  it('ajoute des jours en passant les fins de mois et les années bissextiles', () => {
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2027-01-01', '2028-01-01')).toBe(365);
    expect(daysBetween('2028-01-01', '2029-01-01')).toBe(366);
    expect(() => addDays('2027-02-30', 1)).toThrow(RangeError);
  });

  it('reconnaît les fuseaux IANA', () => {
    expect(isValidTimeZone('Africa/Kinshasa')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});

describe('fuseaux horaires', () => {
  // 23 h 30 UTC le 28 février : déjà le 1er mars à Kinshasa (UTC+1) et à Lubumbashi (UTC+2),
  // encore le 28 février à Abidjan (UTC+0).
  const lateEvening = new Date('2027-02-28T23:30:00Z');

  it('donne le jour local du joueur', () => {
    expect(localDate(lateEvening, 'Africa/Kinshasa')).toBe('2027-03-01');
    expect(localDate(lateEvening, 'Africa/Lubumbashi')).toBe('2027-03-01');
    expect(localDate(lateEvening, 'Africa/Abidjan')).toBe('2027-02-28');
    expect(localDate(new Date('2027-03-01T00:00:00Z'), 'Africa/Abidjan')).toBe('2027-03-01');
  });

  it('débloque à minuit heure locale', () => {
    expect(startOfLocalDay('2027-03-01', 'Africa/Kinshasa').toISOString()).toBe('2027-02-28T23:00:00.000Z');
    expect(startOfLocalDay('2027-03-01', 'Africa/Lubumbashi').toISOString()).toBe('2027-02-28T22:00:00.000Z');
    expect(startOfLocalDay('2027-03-01', 'Africa/Abidjan').toISOString()).toBe('2027-03-01T00:00:00.000Z');
    expect(startOfLocalDay('2027-03-01', 'Africa/Nairobi').toISOString()).toBe('2027-02-28T21:00:00.000Z');
  });

  it('suit les changements d’heure, même à minuit', () => {
    // New York : heure d'été le 14 mars 2027 à 2 h, minuit reste UTC−5.
    expect(startOfLocalDay('2027-03-14', 'America/New_York').toISOString()).toBe('2027-03-14T05:00:00.000Z');
    expect(startOfLocalDay('2027-03-15', 'America/New_York').toISOString()).toBe('2027-03-15T04:00:00.000Z');
    // Santiago : passage à l'heure d'été À minuit (le 5 septembre 2027, minuit n'existe pas).
    const santiago = startOfLocalDay('2027-09-05', 'America/Santiago');
    expect(localDate(santiago, 'America/Santiago')).toBe('2027-09-05');
    expect(localDate(new Date(santiago.getTime() - 1000), 'America/Santiago')).toBe('2027-09-04');
  });

  it('le premier instant du jour est bien celui de la date choisie', () => {
    for (const zone of [
      'Africa/Kinshasa',
      'Africa/Dakar',
      'Africa/Douala',
      'Pacific/Kiritimati',
      'Pacific/Pago_Pago',
    ]) {
      const start = startOfLocalDay('2027-06-15', zone);
      expect(localDate(start, zone)).toBe('2027-06-15');
      expect(localDate(new Date(start.getTime() - 1000), zone)).toBe('2027-06-14');
    }
  });
});

describe('choix de la date de fin', () => {
  const now = new Date('2027-02-28T23:30:00Z');

  it('compte les jours dans le calendrier du joueur', () => {
    expect(lockDateRange(now, 'Africa/Kinshasa', rules)).toEqual({
      today: '2027-03-01',
      min: '2027-03-02',
      max: '2032-02-28',
    });
    expect(lockDateRange(now, 'Africa/Abidjan', rules).min).toBe('2027-03-01');
  });

  it('refuse aujourd’hui, le passé, trop loin et les dates invalides', () => {
    const context = { now, timeZone: 'Africa/Kinshasa', rules };
    expect(checkLockDate('2027-03-01', context)).toBe('too_soon');
    expect(checkLockDate('2026-12-25', context)).toBe('too_soon');
    expect(checkLockDate('2027-03-02', context)).toBeNull();
    expect(checkLockDate('2032-02-28', context)).toBeNull();
    expect(checkLockDate('2032-02-29', context)).toBe('too_far');
    expect(checkLockDate('2027-02-30', context)).toBe('invalid');
    expect(checkLockDate(undefined, context)).toBe('invalid');
  });

  it('le même instant donne une date minimale différente selon le pays', () => {
    expect(checkLockDate('2027-03-01', { now, timeZone: 'Africa/Abidjan', rules })).toBeNull();
    expect(checkLockDate('2027-03-01', { now, timeZone: 'Africa/Kinshasa', rules })).toBe('too_soon');
  });
});
