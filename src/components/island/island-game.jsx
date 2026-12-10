'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useMemo, useOptimistic, useState, useTransition } from 'react';
import { moveItemAction, placeItemAction, placeShopItemAction } from '@/actions/island';
import { buttonClasses } from '@/components/ui/button';
import { IslandMark } from '@/components/site/island-mark';
import { LeaderboardPanel } from '@/components/leaderboards/leaderboard-panel';
import { ShopPanel } from '@/components/shop/shop-panel';
import { buildableCells, createIsland } from '@/lib/island/terrain';
import { cellKey } from '@/lib/island/placement';
import { initialQuality, saveQuality, useIslandStore, webglSupported } from './store';

// L'île à l'écran : la scène 3D (chargée après la page, sans rendu serveur) et ses commandes :
// poser un élément gagné ou acheté, déplacer un élément, tourner la vue, choisir la qualité,
// ouvrir la boutique. Après un dépôt réussi, une courte pluie de pièces tombe une fois.

/**
 * @typedef {object} SceneCopy
 * @property {string} loading
 * @property {string} noWebgl
 * @property {string} place
 * @property {string} choose
 * @property {string} chooseLead
 * @property {string} tapCell
 * @property {string} rotate
 * @property {string} confirm
 * @property {string} moveConfirm
 * @property {string} cancel
 * @property {string} auto
 * @property {string} move
 * @property {string} close
 * @property {string} rotateLeft
 * @property {string} rotateRight
 * @property {string} qualityHigh
 * @property {string} qualityLight
 * @property {string} full
 * @property {string} placeShop
 * @property {Record<string, string>} kinds
 * @property {Record<string, string>} errors
 */

/** @param {{ label: string }} props */
function SceneLoading({ label }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(90%_60%_at_50%_45%,#bfe8f0_0%,#8fd3ee_70%)]">
      <div className="flex flex-col items-center gap-3 text-lagoon-deep">
        <IslandMark className="size-24 animate-pulse motion-reduce:animate-none" />
        <p className="text-sm font-semibold">{label}</p>
      </div>
    </div>
  );
}

const IslandScene = dynamic(() => import('./scene'), { ssr: false });

/**
 * Si la scène échoue (contexte 3D refusé, module non chargé hors ligne…), le reste de l'écran
 * reste utilisable : épargne, dépôt, retrait.
 *
 * @extends {Component<{ fallback: import('react').ReactNode, children: import('react').ReactNode }, { failed: boolean }>}
 */
class SceneBoundary extends Component {
  /** @type {{ failed: boolean }} */
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    useIslandStore.getState().markUnsupported();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Point qui pulse sur un bouton : quelque chose attend le joueur. */
function PulseDot() {
  return (
    <span aria-hidden="true" className="absolute -top-1 -right-1 flex size-3.5">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-lagoon-bright opacity-80 motion-reduce:animate-none" />
      <span className="relative inline-flex size-3.5 rounded-full border-2 border-white bg-lagoon-bright" />
    </span>
  );
}

/** Dernier dépôt fêté sur cet appareil. */
const PARTY_KEY = 'ilot-party';

/** Bouton rond des commandes de la vue. */
const roundButton =
  'pointer-events-auto flex size-11 items-center justify-center rounded-full border border-white/70 bg-white/85 text-lagoon-deep shadow-[0_8px_20px_-10px_rgb(7_59_76/0.6)] backdrop-blur transition-colors hover:bg-white';

/**
 * @param {{
 *   island: import('./scene').SceneIsland,
 *   toPlace: number,
 *   freeKinds: string[],
 *   shopToPlace: { purchaseId: string, kind: string }[],
 *   shop: {
 *     entries: import('@/components/shop/shop-panel').ShopPanelEntry[],
 *     available: string,
 *     copy: import('@/components/shop/shop-panel').ShopPanelCopy,
 *   } | null,
 *   leaderboards: {
 *     copy: import('@/components/leaderboards/leaderboard-panel').LeaderboardCopy,
 *     intlLocale: string,
 *     hasCity: boolean,
 *   },
 *   celebrateKey: string | null,
 *   copy: SceneCopy,
 *   panels: { house: import('react').ReactNode, vault: import('react').ReactNode },
 * }} props
 */
export function IslandGame({
  island,
  toPlace,
  freeKinds,
  shopToPlace,
  shop,
  leaderboards,
  celebrateKey,
  copy,
  panels,
}) {
  const placing = useIslandStore((state) => state.placing);
  const cell = useIslandStore((state) => state.cell);
  const rotation = useIslandStore((state) => state.rotation);
  const selectedId = useIslandStore((state) => state.selectedId);
  const panel = useIslandStore((state) => state.panel);
  const quality = useIslandStore((state) => state.quality);
  const unsupported = useIslandStore((state) => state.unsupported);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [pending, startTransition] = useTransition();
  const [items, applyOptimistic] = useOptimistic(
    island.items,
    /** @param {import('./scene').SceneItem[]} current @param {import('./scene').SceneItem} next */
    (current, next) => [...current.filter((item) => item.id !== next.id), next],
  );
  const shape = useMemo(() => createIsland(island.seed, island.bigCount), [island.seed, island.bigCount]);
  const sceneIsland = useMemo(() => ({ ...island, items }), [island, items]);
  const selected = items.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    const state = useIslandStore.getState();
    if (webglSupported()) state.setQuality(initialQuality());
    else state.markUnsupported();
    return () => useIslandStore.getState().stopPlacing();
  }, []);

  // Pluie de pièces après un dépôt réussi, une seule fois par dépôt et par appareil.
  useEffect(() => {
    if (!celebrateKey) return;
    try {
      if (localStorage.getItem(PARTY_KEY) === celebrateKey) return;
      localStorage.setItem(PARTY_KEY, celebrateKey);
    } catch {
      return;
    }
    useIslandStore.getState().requestParty();
  }, [celebrateKey]);

  /** Première case libre, au plus près de la maison. */
  function autoCell() {
    const movingId = placing?.mode === 'move' ? placing.itemId : null;
    const occupied = new Set(items.filter((item) => item.id !== movingId).map((item) => cellKey(item.x, item.z)));
    const free = buildableCells(shape).find(({ x, z }) => !occupied.has(cellKey(x, z)));
    if (free) useIslandStore.getState().chooseCell(free);
    else setError(copy.full);
  }

  function confirm() {
    if (!placing || !cell) return;
    setError(null);
    const target = { x: cell.x, z: cell.z, rotation };
    startTransition(async () => {
      let result;
      if (placing.mode === 'place') {
        applyOptimistic({ id: `pending-${cellKey(cell.x, cell.z)}`, kind: placing.kind, ...target });
        result = await placeItemAction({ kind: placing.kind, ...target });
      } else if (placing.mode === 'shop') {
        applyOptimistic({ id: `pending-${placing.purchaseId}`, kind: placing.kind, ...target });
        result = await placeShopItemAction({ purchaseId: placing.purchaseId, ...target });
      } else {
        applyOptimistic({ id: placing.itemId, kind: placing.kind, ...target });
        result = await moveItemAction({ itemId: placing.itemId, ...target });
      }
      if (result.ok) useIslandStore.getState().stopPlacing();
      else setError(copy.errors[result.error] ?? copy.errors.network);
    });
  }

  /** @param {{ id: string, kind: string, placement: 'CELL' | 'ROAMING' }} purchase */
  function onBought(purchase) {
    // Un objet acheté se pose tout de suite ; oiseaux et voilier arrivent seuls.
    if (purchase.placement !== 'CELL') return;
    setError(null);
    useIslandStore.getState().startPlacing({ mode: 'shop', purchaseId: purchase.id, kind: purchase.kind });
  }

  const fallback = (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[radial-gradient(90%_60%_at_50%_45%,#bfe8f0_0%,#8fd3ee_70%)] p-8 text-center">
      <IslandMark className="size-28" />
      <p className="max-w-xs text-sm font-medium text-lagoon-deep">{copy.noWebgl}</p>
    </div>
  );

  return (
    <>
      <div className="absolute inset-0" data-testid="island-scene">
        <SceneLoading label={copy.loading} />
        <div className="absolute inset-0">
          {unsupported ? (
            fallback
          ) : (
            <SceneBoundary fallback={fallback}>
              <IslandScene island={sceneIsland} />
            </SceneBoundary>
          )}
        </div>
      </div>

      {/* Commandes de la vue (pas de scène, pas de commandes) */}
      <div
        hidden={unsupported}
        className="pointer-events-none absolute top-1/2 right-3 z-10 flex -translate-y-1/2 flex-col gap-2"
      >
        <button
          type="button"
          className={roundButton}
          aria-label={copy.rotateLeft}
          onClick={() => useIslandStore.getState().turn(-1)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className={roundButton}
          aria-label={copy.rotateRight}
          onClick={() => useIslandStore.getState().turn(1)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              d="M20 12a8 8 0 1 1-2.5-5.8M20 4v4h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
        {quality ? (
          <button
            type="button"
            className={`${roundButton} text-[0.65rem] font-bold`}
            aria-label={quality === 'high' ? copy.qualityHigh : copy.qualityLight}
            aria-pressed={quality === 'high'}
            onClick={() => {
              const next = quality === 'high' ? 'light' : 'high';
              saveQuality(next);
              useIslandStore.getState().setQuality(next);
            }}
          >
            {quality === 'high' ? 'HD' : 'SD'}
          </button>
        ) : null}
      </div>

      {/* Bas de l'écran : poser, déplacer, panneaux */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-20 flex justify-center px-4">
        {placing ? (
          <section
            aria-live="polite"
            className="pointer-events-auto w-full max-w-md rounded-[var(--radius-card)] border border-line bg-white/95 p-4 shadow-[0_20px_40px_-20px_rgb(7_59_76/0.5)] backdrop-blur"
          >
            <p className="text-sm font-semibold text-ink">
              {copy.kinds[placing.kind] ?? placing.kind} · <span className="font-normal text-mist">{copy.tapCell}</span>
            </p>
            {error ? (
              <p role="alert" className="mt-2 text-sm font-medium text-alert">
                {error}
              </p>
            ) : null}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={autoCell} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                {copy.auto}
              </button>
              <button
                type="button"
                onClick={() => useIslandStore.getState().rotateItem()}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                {copy.rotate}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  useIslandStore.getState().stopPlacing();
                }}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                onClick={confirm}
                disabled={!cell || pending}
                aria-busy={pending}
                className={buttonClasses({ size: 'sm' })}
              >
                {placing.mode === 'move' ? copy.moveConfirm : copy.confirm}
              </button>
            </div>
          </section>
        ) : picker ? (
          <section
            aria-labelledby="picker-title"
            className="pointer-events-auto w-full max-w-md rounded-[var(--radius-card)] border border-line bg-white/95 p-4 shadow-[0_20px_40px_-20px_rgb(7_59_76/0.5)] backdrop-blur"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="picker-title" className="text-base font-bold text-lagoon-deep">
                  {copy.choose}
                </h2>
                <p className="text-xs text-mist">{copy.chooseLead}</p>
              </div>
              <button
                type="button"
                onClick={() => setPicker(false)}
                className="text-sm font-semibold text-lagoon underline-offset-4 hover:underline"
              >
                {copy.close}
              </button>
            </div>
            <ul className="mt-3 grid grid-cols-3 gap-2">
              {freeKinds.map((kind) => (
                <li key={kind}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicker(false);
                      setError(null);
                      useIslandStore.getState().startPlacing({ mode: 'place', kind });
                    }}
                    className="w-full rounded-[var(--radius-field)] border border-line bg-foam px-2 py-3 text-sm font-semibold text-ink transition-colors hover:border-lagoon hover:bg-white"
                  >
                    {copy.kinds[kind] ?? kind}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : selected ? (
          <section className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-[var(--radius-card)] border border-line bg-white/95 p-4 shadow-[0_20px_40px_-20px_rgb(7_59_76/0.5)] backdrop-blur">
            <p className="font-semibold text-ink">{copy.kinds[selected.kind] ?? selected.kind}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => useIslandStore.getState().select(null)}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                {copy.close}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  useIslandStore
                    .getState()
                    .startPlacing(
                      { mode: 'move', itemId: selected.id, kind: selected.kind },
                      { x: selected.x, z: selected.z },
                      selected.rotation,
                    );
                }}
                className={buttonClasses({ size: 'sm' })}
              >
                {copy.move}
              </button>
            </div>
          </section>
        ) : panel === 'shop' ? (
          shop ? (
            <ShopPanel
              entries={shop.entries}
              available={shop.available}
              copy={shop.copy}
              onClose={() => useIslandStore.getState().openPanel(null)}
              onBought={onBought}
            />
          ) : null
        ) : panel === 'leaderboards' ? (
          <LeaderboardPanel
            copy={leaderboards.copy}
            intlLocale={leaderboards.intlLocale}
            hasCity={leaderboards.hasCity}
            onClose={() => useIslandStore.getState().openPanel(null)}
          />
        ) : panel ? (
          <section className="pointer-events-auto w-full max-w-md rounded-[var(--radius-card)] border border-line bg-white/95 p-4 shadow-[0_20px_40px_-20px_rgb(7_59_76/0.5)] backdrop-blur">
            {panels[panel]}
            <button
              type="button"
              onClick={() => useIslandStore.getState().openPanel(null)}
              className="mt-3 text-sm font-semibold text-lagoon underline-offset-4 hover:underline"
            >
              {copy.close}
            </button>
          </section>
        ) : toPlace > 0 || shopToPlace.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-2">
            {toPlace > 0 ? (
              <button
                type="button"
                onClick={() => setPicker(true)}
                className={buttonClasses({ size: 'md', className: 'pointer-events-auto relative' })}
              >
                <PulseDot />
                {copy.place.replace('{count}', String(toPlace))}
              </button>
            ) : null}
            {shopToPlace.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  const [next] = shopToPlace;
                  setError(null);
                  useIslandStore
                    .getState()
                    .startPlacing({ mode: 'shop', purchaseId: next.purchaseId, kind: next.kind });
                }}
                className={buttonClasses({ size: 'md', className: 'pointer-events-auto relative' })}
              >
                <PulseDot />
                {copy.placeShop.replace('{count}', String(shopToPlace.length))}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
