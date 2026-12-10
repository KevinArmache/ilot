'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { IslandThumb } from './island-thumb';

// Classements (section 3.6) : panneau flottant par-dessus l'île, avec les quatre classements,
// la zone (Afrique, pays, ville) et la place du joueur toujours en avant. Les données viennent
// de /api/leaderboards, sans aucun montant.

/** @typedef {typeof import('@/i18n/translations/fr.json')['leaderboards']} LeaderboardCopy */
/** @typedef {'streak' | 'month' | 'island'} Board */
/** @typedef {'africa' | 'country' | 'city'} Area */
/** @typedef {Board | 'friends'} Tab */
/**
 * @typedef {{ key: string, status: 'ok', data: import('@/lib/leaderboards/service').Leaderboard, gained: number }
 *   | { key: string, status: 'error' | 'too_many' | 'no_city' }} Result
 */

const TABS = /** @type {const} */ (['streak', 'month', 'island', 'friends']);
const BOARDS = /** @type {const} */ (['streak', 'month', 'island']);
const AREAS = /** @type {const} */ (['africa', 'country', 'city']);
const RANKS_KEY = 'ilot-ranks';

/**
 * @param {Record<string, string>} forms
 * @param {Intl.LDMLPluralRule} category
 */
function pick(forms, category) {
  return forms[category] ?? forms.other;
}

/**
 * @param {string} template
 * @param {Record<string, string | number>} values
 */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}

/**
 * Places gagnées depuis la dernière visite de ce classement, sur cet appareil. La place est
 * gardée sans montant ni nom.
 *
 * @param {string} key
 * @param {number | null} rank
 */
function rememberRank(key, rank) {
  try {
    /** @type {Record<string, number>} */
    const saved = JSON.parse(localStorage.getItem(RANKS_KEY) ?? '{}');
    const previous = saved[key];
    if (rank === null) delete saved[key];
    else saved[key] = rank;
    localStorage.setItem(RANKS_KEY, JSON.stringify(saved));
    return typeof previous === 'number' && rank !== null && rank < previous ? previous - rank : 0;
  } catch {
    return 0;
  }
}

/**
 * Boutons d'un choix exclusif (onglets du classement, zone).
 *
 * @template {string} T
 * @param {{ label: string, options: readonly T[], value: T, names: Record<T, string>, onChange: (value: T) => void, small?: boolean }} props
 */
function Choice({ label, options, value, names, onChange, small = false }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-full bg-foam p-1">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className={`min-h-9 flex-1 rounded-full px-2 font-semibold transition-colors ${small ? 'text-xs' : 'text-sm'} ${
            option === value ? 'bg-lagoon-deep text-white shadow-sm' : 'text-lagoon-deep hover:bg-white'
          }`}
        >
          {names[option]}
        </button>
      ))}
    </div>
  );
}

/**
 * @param {{
 *   copy: LeaderboardCopy,
 *   intlLocale: string,
 *   hasCity: boolean,
 *   onClose: () => void,
 * }} props
 */
export function LeaderboardPanel({ copy, intlLocale, hasCity, onClose }) {
  const [tab, setTab] = useState(/** @type {Tab} */ ('streak'));
  const [area, setArea] = useState(/** @type {Area} */ ('africa'));
  const [friendsBoard, setFriendsBoard] = useState(/** @type {Board} */ ('streak'));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(/** @type {Result | null} */ (null));

  const board = tab === 'friends' ? friendsBoard : tab;
  const scope = tab === 'friends' ? 'friends' : area;
  const key = `${board}:${scope}`;
  const current = result?.key === key ? result : null;

  useEffect(() => {
    if (scope === 'city' && !hasCity) return undefined;
    const controller = new AbortController();
    fetch(`/api/leaderboards?board=${board}&scope=${scope}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (response.status === 429) return setResult({ key, status: 'too_many' });
        if (response.status === 409) return setResult({ key, status: 'no_city' });
        if (!response.ok) return setResult({ key, status: 'error' });
        /** @type {import('@/lib/leaderboards/service').Leaderboard} */
        const data = await response.json();
        const gained = data.viewer?.listed ? rememberRank(key, data.viewer.rank) : 0;
        setResult({ key, status: 'ok', data, gained });
      })
      .catch(() => {
        // Panneau fermé ou onglet changé : la réponse n'est plus attendue.
        if (!controller.signal.aborted) setResult({ key, status: 'error' });
      });
    return () => controller.abort();
  }, [board, scope, key, hasCity, attempt]);

  const ordinalRules = new Intl.PluralRules(intlLocale, { type: 'ordinal' });
  const countRules = new Intl.PluralRules(intlLocale);
  const numbers = new Intl.NumberFormat(intlLocale);
  /** @param {number} rank */
  const ordinal = (rank) => fill(pick(copy.ordinal, ordinalRules.select(rank)), { rank: numbers.format(rank) });
  /** @param {number} score */
  const scoreLabel = (score) =>
    fill(pick(copy.units[board], countRules.select(score)), { count: numbers.format(score) });

  const noCity = (scope === 'city' && !hasCity) || current?.status === 'no_city';
  const viewer = current?.status === 'ok' ? current.data.viewer : null;
  const rows = current?.status === 'ok' ? current.data.rows : [];

  return (
    <section
      aria-labelledby="leaderboards-title"
      className="pointer-events-auto flex max-h-[min(38rem,calc(100dvh-23.5rem-env(safe-area-inset-bottom)))] min-h-64 w-full max-w-md flex-col rounded-[var(--radius-card)] border border-line bg-white/95 shadow-[0_20px_40px_-20px_rgb(7_59_76/0.5)] backdrop-blur"
    >
      <header className="space-y-2.5 border-b border-line px-4 pt-3.5 pb-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="leaderboards-title" className="text-lg font-bold text-lagoon-deep">
            {copy.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-sm font-semibold text-lagoon underline-offset-4 hover:underline"
          >
            {copy.close}
          </button>
        </div>
        <Choice label={copy.tabsLabel} options={TABS} value={tab} names={copy.tabs} onChange={setTab} small />
        {tab === 'friends' ? (
          <Choice
            label={copy.boardsLabel}
            options={BOARDS}
            value={friendsBoard}
            names={copy.tabs}
            onChange={setFriendsBoard}
            small
          />
        ) : (
          <Choice label={copy.scopesLabel} options={AREAS} value={area} names={copy.scopes} onChange={setArea} small />
        )}
      </header>

      <div className="overflow-y-auto overscroll-contain p-4" aria-live="polite" aria-busy={!current && !noCity}>
        <p className="mb-3 text-xs text-mist">{copy.hints[board]}</p>
        {noCity ? (
          <div className="space-y-3 text-sm text-ink">
            <p>{copy.noCity}</p>
            <Link href="/account#city" className="font-semibold text-lagoon underline-offset-4 hover:underline">
              {copy.chooseCity}
            </Link>
          </div>
        ) : !current ? (
          <p className="text-sm text-mist">{copy.loading}</p>
        ) : current.status !== 'ok' ? (
          <div role="alert" className="space-y-3 text-sm text-ink">
            <p>{current.status === 'too_many' ? copy.tooMany : copy.error}</p>
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setAttempt((value) => value + 1);
              }}
              className="font-semibold text-lagoon underline-offset-4 hover:underline"
            >
              {copy.retry}
            </button>
          </div>
        ) : (
          <>
            {viewer ? (
              <div className="mb-3 rounded-[var(--radius-field)] border border-sand-deep/60 bg-sand/60 px-3 py-2.5 text-sm text-ink">
                {viewer.rank === null ? (
                  <p>{copy.noScore[board]}</p>
                ) : viewer.listed ? (
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {fill(copy.yourPlace, { rank: ordinal(viewer.rank) })}
                    {current.gained > 0 ? (
                      <span
                        role="status"
                        aria-label={fill(pick(copy.gainedLabel, countRules.select(current.gained)), {
                          count: current.gained,
                        })}
                        className="rounded-full bg-palm px-2 py-0.5 text-xs font-bold text-white motion-safe:animate-gained"
                      >
                        {fill(pick(copy.gained, countRules.select(current.gained)), { count: current.gained })}
                      </span>
                    ) : null}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="font-semibold">{fill(copy.wouldBe, { rank: ordinal(viewer.rank) })}</p>
                    <Link
                      href="/leaderboards/consent"
                      className="inline-block font-semibold text-lagoon underline-offset-4 hover:underline"
                    >
                      {copy.join}
                    </Link>
                  </div>
                )}
              </div>
            ) : null}

            {rows.length ? (
              <ol className="space-y-1.5">
                {rows.map((row, index) => (
                  <li key={`${row.rank}-${row.name}`}>
                    {index > 0 && row.rank > rows[index - 1].rank + 1 ? (
                      <p aria-hidden="true" className="py-1 text-center text-xs text-mist">
                        ⋯
                      </p>
                    ) : null}
                    <div
                      aria-current={row.me ? 'true' : undefined}
                      className={`flex items-center gap-3 rounded-[var(--radius-field)] border px-2.5 py-2 ${
                        row.me ? 'border-lagoon-bright bg-lagoon-bright/10' : 'border-line bg-foam/60'
                      }`}
                    >
                      <span className="w-9 shrink-0 text-center text-sm font-extrabold text-lagoon-deep tabular-nums">
                        {ordinal(row.rank)}
                      </span>
                      <IslandThumb
                        seed={row.island.seed}
                        bigCount={row.island.bigCount}
                        level={row.island.level}
                        extraFloors={row.island.extraFloors}
                        className="h-9 w-13 shrink-0"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-ink">{row.name}</span>
                          {row.me ? (
                            <span className="shrink-0 rounded-full bg-lagoon-deep px-1.5 py-px text-[0.65rem] font-bold text-white uppercase">
                              {copy.me}
                            </span>
                          ) : null}
                        </span>
                        {row.city ? <span className="block truncate text-xs text-mist">{row.city}</span> : null}
                      </span>
                      <span className="shrink-0 text-right text-xs font-semibold text-ink tabular-nums">
                        {scoreLabel(row.score)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-mist">{scope === 'friends' ? copy.emptyFriends : copy.empty}</p>
            )}

            {scope === 'friends' ? (
              <Link
                href="/account#friends"
                className="mt-3 inline-block text-sm font-semibold text-lagoon underline-offset-4 hover:underline"
              >
                {copy.addFriends}
              </Link>
            ) : null}
          </>
        )}
        <p className="mt-4 border-t border-line pt-3 text-xs text-mist">{copy.lead}</p>
      </div>
    </section>
  );
}
