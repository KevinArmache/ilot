import { describe, expect, it } from 'vitest';
import { rejects, withPlayer } from '@/test/players';
import { ProfileDetailsError, updateProfileDetails } from './player.js';

// Nom et numéro mobile money corrigés dans « Mon compte » (`pnpm test:db` sur PGlite).

describe('nom et numéro du profil', () => {
  it('enregistre les changements, met le nom du compte à jour et masque les numéros dans l’audit', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const result = await updateProfileDetails(
        { userId, legalName: 'Awa Mbuyi Kalala', mobileMoneyNumber: '+243997654321' },
        { db: tx },
      );
      expect(result).toEqual({ changed: ['legalName', 'mobileMoneyNumber'] });
      expect(
        await tx.playerProfile.findUniqueOrThrow({
          where: { userId },
          select: { legalName: true, mobileMoneyNumber: true },
        }),
      ).toEqual({ legalName: 'Awa Mbuyi Kalala', mobileMoneyNumber: '+243997654321' });
      expect(await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } })).toEqual({
        name: 'Awa Mbuyi Kalala',
      });

      const audit = await tx.auditLog.findFirstOrThrow({
        where: { actorId: userId, action: 'profile.updated' },
        select: { data: true },
      });
      expect(audit.data).toEqual({
        changed: ['legalName', 'mobileMoneyNumber'],
        numberBefore: '+243…78',
        numberAfter: '+243…21',
      });
      expect(JSON.stringify(audit.data)).not.toContain('812345678');

      // Rien de nouveau : aucune écriture.
      expect(
        await updateProfileDetails(
          { userId, legalName: 'Awa Mbuyi Kalala', mobileMoneyNumber: '+243997654321' },
          { db: tx },
        ),
      ).toEqual({ changed: [] });
    });
  });

  it('garde le nom une fois l’identité vérifiée ; la base refuse un numéro d’un autre pays', async () => {
    await withPlayer(0n, async (tx, userId) => {
      await tx.playerProfile.update({ where: { userId }, data: { kycLevel: 2 } });
      await expect(
        updateProfileDetails({ userId, legalName: 'Autre Nom', mobileMoneyNumber: '+243812345678' }, { db: tx }),
      ).rejects.toBeInstanceOf(ProfileDetailsError);
      // Le numéro, lui, peut encore changer.
      expect(
        await updateProfileDetails({ userId, legalName: 'Awa Mbuyi', mobileMoneyNumber: '+243997654321' }, { db: tx }),
      ).toEqual({ changed: ['mobileMoneyNumber'] });

      expect(
        await rejects(tx, () =>
          tx.playerProfile.update({ where: { userId }, data: { mobileMoneyNumber: '+254712345678' } }),
        ),
      ).toMatch(/must start with \+243/);
    });
  });
});
