import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { prisma } from '../prisma.js';
import { inTransaction } from '../transaction.js';
import { recordAudit } from '../audit.js';
import { getFriendRules } from '../settings.js';
import { firstName } from '../leaderboards/service.js';

// Amis (classement « Entre amis », section 3.6) : un joueur crée un lien à usage unique et
// l'envoie ; celui qui l'ouvre et accepte devient son ami. Les deux ont donc dit oui, et chacun
// peut retirer l'amitié en un geste. Seule l'empreinte du lien est gardée en base.

/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {'not_found' | 'expired' | 'used' | 'self' | 'already_friends' | 'limit' | 'no_profile'} FriendErrorCode */

export class FriendError extends Error {
  /** @param {FriendErrorCode} code */
  constructor(code) {
    super(code);
    this.name = 'FriendError';
    this.code = code;
  }
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** @param {string} token */
export function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Paire rangée dans l'ordre des identifiants (une amitié n'est enregistrée qu'une fois).
 *
 * @param {string} one
 * @param {string} other
 */
function pair(one, other) {
  return one < other ? { userAId: one, userBId: other } : { userAId: other, userBId: one };
}

/**
 * Nombre d'amis d'un joueur.
 *
 * @param {Db} db
 * @param {string} userId
 */
function countFriends(db, userId) {
  return db.friendship.count({ where: { OR: [{ userAId: userId }, { userBId: userId }] } });
}

/**
 * Nouveau lien d'ami. Le lien en clair n'est rendu qu'ici, une seule fois.
 *
 * @param {{ userId: string, now?: Date }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<{ token: string, expiresAt: Date }>}
 */
export async function createFriendInvite({ userId, now = new Date() }, { db = prisma } = {}) {
  const profile = await db.playerProfile.findUnique({ where: { userId }, select: { userId: true } });
  if (!profile) throw new FriendError('no_profile');
  const { inviteHours } = await getFriendRules({ db });
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + inviteHours * 3_600_000);
  await db.friendInvite.create({
    data: { id: randomUUID(), tokenHash: tokenHash(token), userId, expiresAt, createdAt: now },
    select: { id: true },
  });
  return { token, expiresAt };
}

/**
 * Ce que voit celui qui ouvre un lien : le prénom de celui qui l'invite, et l'état du lien.
 *
 * @param {{ token: string, viewerId?: string | null, now?: Date }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<{ inviter: string, state: 'open' | 'expired' | 'used' | 'self' | 'already_friends' } | null>}
 */
export async function readFriendInvite({ token, viewerId = null, now = new Date() }, { db = prisma } = {}) {
  if (!TOKEN_PATTERN.test(token)) return null;
  const invite = await db.friendInvite.findUnique({
    where: { tokenHash: tokenHash(token) },
    select: {
      userId: true,
      expiresAt: true,
      usedAt: true,
      user: { select: { profile: { select: { legalName: true } } } },
    },
  });
  if (!invite?.user.profile) return null;
  const inviter = firstName(invite.user.profile.legalName);
  if (invite.usedAt) return { inviter, state: 'used' };
  if (invite.expiresAt <= now) return { inviter, state: 'expired' };
  if (viewerId === invite.userId) return { inviter, state: 'self' };
  if (viewerId) {
    const existing = await db.friendship.findUnique({
      where: { userAId_userBId: pair(viewerId, invite.userId) },
      select: { createdAt: true },
    });
    if (existing) return { inviter, state: 'already_friends' };
  }
  return { inviter, state: 'open' };
}

/**
 * Accepte un lien : les deux joueurs deviennent amis, le lien ne sert plus.
 *
 * @param {{ userId: string, token: string, now?: Date, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<{ friendId: string }>}
 */
export async function acceptFriendInvite({ userId, token, now = new Date(), headers }, { db = prisma } = {}) {
  if (!TOKEN_PATTERN.test(token)) throw new FriendError('not_found');
  return inTransaction(db, async (tx) => {
    const invite = await tx.friendInvite.findUnique({
      where: { tokenHash: tokenHash(token) },
      select: { id: true, userId: true, expiresAt: true, usedAt: true },
    });
    if (!invite) throw new FriendError('not_found');
    if (invite.usedAt) throw new FriendError('used');
    if (invite.expiresAt <= now) throw new FriendError('expired');
    if (invite.userId === userId) throw new FriendError('self');
    const profiles = await tx.playerProfile.count({ where: { userId: { in: [userId, invite.userId] } } });
    if (profiles !== 2) throw new FriendError('no_profile');
    const key = pair(userId, invite.userId);
    if (await tx.friendship.findUnique({ where: { userAId_userBId: key }, select: { createdAt: true } })) {
      throw new FriendError('already_friends');
    }
    const { maxFriends } = await getFriendRules({ db: tx });
    const [mine, theirs] = await Promise.all([countFriends(tx, userId), countFriends(tx, invite.userId)]);
    if (mine >= maxFriends || theirs >= maxFriends) throw new FriendError('limit');
    // Un seul usage, même si deux personnes ouvrent le lien en même temps.
    const used = await tx.friendInvite.updateMany({
      where: { id: invite.id, usedAt: null },
      data: { usedAt: now, usedById: userId },
    });
    if (used.count !== 1) throw new FriendError('used');
    await tx.friendship.create({ data: { ...key, createdAt: now }, select: { createdAt: true } });
    await recordAudit(tx, {
      actorId: userId,
      action: 'friends.accepted',
      targetType: 'user',
      targetId: invite.userId,
      data: { inviteId: invite.id },
      headers,
    });
    return { friendId: invite.userId };
  });
}

/**
 * Retire une amitié (l'un ou l'autre, à tout moment).
 *
 * @param {{ userId: string, friendId: string, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 */
export async function removeFriend({ userId, friendId, headers }, { db = prisma } = {}) {
  const removed = await db.friendship.deleteMany({ where: pair(userId, friendId) });
  if (removed.count === 0) throw new FriendError('not_found');
  await recordAudit(db, {
    actorId: userId,
    action: 'friends.removed',
    targetType: 'user',
    targetId: friendId,
    headers,
  });
}

/**
 * Amis d'un joueur, par prénom. L'identifiant sert seulement à retirer une amitié.
 *
 * @param {string} userId
 * @param {{ db?: Db }} [options]
 * @returns {Promise<{ id: string, name: string, since: Date }[]>}
 */
export async function listFriends(userId, { db = prisma } = {}) {
  const rows = await db.friendship.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    select: {
      createdAt: true,
      userA: { select: { id: true, profile: { select: { legalName: true } } } },
      userB: { select: { id: true, profile: { select: { legalName: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((row) => {
    const friend = row.userA.id === userId ? row.userB : row.userA;
    return { id: friend.id, name: firstName(friend.profile?.legalName ?? ''), since: row.createdAt };
  });
}
