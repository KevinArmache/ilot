import { getSession } from '@/lib/dal';
import { getLeaderboard } from '@/lib/leaderboards/service';
import { prisma } from '@/lib/prisma';
import { consumeRateLimit } from '@/lib/rate-limit';

// Classements lus par le panneau de l'île (section 3.6). Réservé au joueur connecté ; la
// réponse ne contient jamais de montant, de nom réel ni de numéro (voir le service) et ne
// se garde dans aucun cache partagé.

const BOARDS = new Set(['streak', 'month', 'island']);
const SCOPES = new Set(['africa', 'country', 'city', 'friends']);
const PRIVATE = { 'Cache-Control': 'private, no-store' };

/**
 * @param {unknown} body
 * @param {number} [status]
 */
function reply(body, status = 200) {
  return Response.json(body, { status, headers: PRIVATE });
}

/** @param {Request} request */
export async function GET(request) {
  const session = await getSession();
  if (!session) return reply({ error: 'unauthorized' }, 401);
  const profile = await prisma.playerProfile.findUnique({
    where: { userId: session.user.id },
    select: { countryCode: true, cityId: true },
  });
  if (!profile) return reply({ error: 'no_profile' }, 403);

  const params = new URL(request.url).searchParams;
  const board = params.get('board') ?? '';
  const scopeKind = params.get('scope') ?? '';
  if (!BOARDS.has(board) || !SCOPES.has(scopeKind)) return reply({ error: 'invalid' }, 400);
  if (scopeKind === 'city' && !profile.cityId) return reply({ error: 'no_city' }, 409);
  if (!(await consumeRateLimit('leaderboardUser', session.user.id))) return reply({ error: 'too_many' }, 429);

  /** @type {import('@/lib/leaderboards/service').Scope} */
  const scope =
    scopeKind === 'country'
      ? { kind: 'country', code: profile.countryCode }
      : scopeKind === 'city'
        ? { kind: 'city', id: /** @type {string} */ (profile.cityId) }
        : scopeKind === 'friends'
          ? { kind: 'friends' }
          : { kind: 'africa' };
  const leaderboard = await getLeaderboard({
    viewerId: session.user.id,
    board: /** @type {import('@/lib/leaderboards/service').Board} */ (board),
    scope,
  });
  return reply(leaderboard);
}
