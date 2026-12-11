import { describe, expect, it } from 'vitest';
import { groupByMonth, historyHref, kindOfFilter, parseHistoryFilter, parseHistoryPage } from './history.js';
import { canCancel, CANCELLED_BY_PLAYER, displayStatus } from './status.js';

describe('page des mouvements', () => {
  it('lit le filtre et la page de l’adresse, sans se laisser piéger', () => {
    expect(parseHistoryFilter('deposits')).toBe('deposits');
    expect(parseHistoryFilter('withdrawals')).toBe('withdrawals');
    expect(parseHistoryFilter('DROP TABLE')).toBe('all');
    expect(parseHistoryFilter(['deposits'])).toBe('all');
    expect(parseHistoryPage('3')).toBe(3);
    for (const value of [undefined, '0', '-2', '1.5', '9999', 'abc', ['2']]) expect(parseHistoryPage(value)).toBe(1);
    expect(kindOfFilter('deposits')).toBe('DEPOSIT');
    expect(kindOfFilter('withdrawals')).toBe('WITHDRAWAL');
    expect(kindOfFilter('all')).toBeUndefined();
  });

  it('écrit des adresses courtes', () => {
    expect(historyHref({ filter: 'all' })).toBe('/payments');
    expect(historyHref({ filter: 'all', page: 2 })).toBe('/payments?page=2');
    expect(historyHref({ filter: 'deposits', page: 1 })).toBe('/payments?filter=deposits');
    expect(historyHref({ filter: 'withdrawals', page: 3 })).toBe('/payments?filter=withdrawals&page=3');
  });

  it('regroupe par mois dans le fuseau du joueur', () => {
    const rows = [
      { id: 'a', createdAt: new Date('2026-12-01T10:00:00Z') },
      { id: 'b', createdAt: new Date('2026-11-30T23:30:00Z') }, // déjà le 1er décembre à Kinshasa (UTC+1)
      { id: 'c', createdAt: new Date('2026-11-30T12:00:00Z') },
      { id: 'd', createdAt: new Date('2026-10-02T08:00:00Z') },
    ];
    const groups = groupByMonth(rows, { locale: 'fr-FR', timeZone: 'Africa/Kinshasa' });
    expect(groups.map((group) => [group.key, group.label, group.items.map((row) => row.id)])).toEqual([
      ['2026-12', 'Décembre 2026', ['a', 'b']],
      ['2026-11', 'Novembre 2026', ['c']],
      ['2026-10', 'Octobre 2026', ['d']],
    ]);
    expect(groupByMonth(rows.slice(0, 1), { locale: 'en-US', timeZone: 'UTC' })[0].label).toBe('December 2026');
    expect(groupByMonth([], { locale: 'fr-FR', timeZone: 'UTC' })).toEqual([]);
  });
});

describe('statut vu par le joueur', () => {
  it('affiche « annulé » pour un dépôt fermé par le joueur', () => {
    expect(displayStatus({ status: 'EXPIRED', failureReason: CANCELLED_BY_PLAYER })).toBe('CANCELLED');
    expect(displayStatus({ status: 'FAILED', failureReason: CANCELLED_BY_PLAYER })).toBe('CANCELLED');
    expect(displayStatus({ status: 'EXPIRED', failureReason: null })).toBe('EXPIRED');
    expect(displayStatus({ status: 'FAILED', failureReason: 'declined_on_phone' })).toBe('FAILED');
    // Payé quand même après l'annulation : réussi.
    expect(displayStatus({ status: 'SUCCEEDED', failureReason: CANCELLED_BY_PLAYER })).toBe('SUCCEEDED');
  });

  it('seul un dépôt encore ouvert, que l’équipe ne vérifie pas, s’annule', () => {
    expect(canCancel({ kind: 'DEPOSIT', status: 'PENDING', needsReview: false })).toBe(true);
    expect(canCancel({ kind: 'DEPOSIT', status: 'CREATED', needsReview: false })).toBe(true);
    expect(canCancel({ kind: 'DEPOSIT', status: 'PENDING', needsReview: true })).toBe(false);
    expect(canCancel({ kind: 'DEPOSIT', status: 'SUCCEEDED', needsReview: false })).toBe(false);
    expect(canCancel({ kind: 'WITHDRAWAL', status: 'PENDING', needsReview: false })).toBe(false);
  });
});
