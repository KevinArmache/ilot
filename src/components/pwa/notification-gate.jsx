'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { savePushSubscriptionAction } from '@/actions/pwa';
import { buttonClasses } from '@/components/ui/button';
import { GateCard, GateFrame, GateSteps } from './gate-card';
import { isInstalled, recordGateEvent } from './device';

/**
 * @typedef {object} NotificationCopy
 * @property {string} title
 * @property {string} lead
 * @property {string} button
 * @property {string} pending
 * @property {string} error
 * @property {string} deniedTitle
 * @property {string} deniedLead
 * @property {{ ios: string[], android: string[] }} denied
 * @property {string} retry
 * @property {string} unsupportedTitle
 * @property {string} unsupportedIos
 * @property {string} unsupported
 */

/** @typedef {'ready' | 'checking' | 'prompt' | 'pending' | 'denied' | 'unsupported' | 'error'} GateState */

const SYNC_KEY = 'ilot-push-synced';
const READY_TIMEOUT_MS = 10_000;

/** @param {string} base64 */
function urlBase64ToUint8Array(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Service worker actif ; enregistré ici s'il ne l'est pas encore (développement). */
async function activeRegistration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) await navigator.serviceWorker.register('/serwist/sw.js', { scope: '/', updateViaCache: 'none' });
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('service worker not ready')), READY_TIMEOUT_MS)),
  ]);
}

/**
 * Abonne cet appareil (permission déjà accordée) et l'enregistre pour le joueur, une fois
 * par session d'onglet.
 *
 * @param {string} publicKey
 * @param {string} account
 */
async function syncSubscription(publicKey, account) {
  const registration = /** @type {ServiceWorkerRegistration} */ (await activeRegistration());
  const options = { userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) };
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe(options);
  } else {
    // Clé du serveur changée : l'ancien abonnement ne peut plus recevoir.
    const current = subscription.options?.applicationServerKey;
    const expected = options.applicationServerKey;
    if (current && !sameKey(new Uint8Array(current), expected)) {
      await subscription.unsubscribe();
      subscription = await registration.pushManager.subscribe(options);
    }
  }
  const marker = `${account}|${subscription.endpoint}`;
  if (sessionStorage.getItem(SYNC_KEY) === marker) return;
  const result = await savePushSubscriptionAction(subscription.toJSON());
  if (!result.ok) throw new Error('subscription not saved');
  sessionStorage.setItem(SYNC_KEY, marker);
}

/**
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 */
function sameKey(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Porte des notifications (section 6.1) : tant que les notifications ne sont pas activées sur
 * cet appareil, l'application reste sur cet écran.
 *
 * @param {{
 *   publicKey: string,
 *   account: string,
 *   subscribed: boolean,
 *   platform: import('@/lib/pwa/platform').Platform,
 *   copy: NotificationCopy,
 *   frame?: boolean,
 *   children: import('react').ReactNode,
 * }} props
 */
export function NotificationGate({ publicKey, account, subscribed, platform, copy, frame = false, children }) {
  // Un joueur déjà abonné voit tout de suite son écran ; la vérification se fait ensuite.
  const [state, setState] = useState(/** @type {GateState} */ (subscribed ? 'ready' : 'checking'));
  const shown = useRef(false);
  const stateRef = useRef(state);

  const show = useCallback(
    (/** @type {GateState} */ next) => {
      stateRef.current = next;
      setState(next);
      if (!shown.current && next !== 'ready' && next !== 'checking' && next !== 'pending') {
        shown.current = true;
        recordGateEvent('notifications_shown', platform.os);
      }
    },
    [platform.os],
  );

  const check = useCallback(async () => {
    if (!pushSupported()) return show('unsupported');
    const permission = Notification.permission;
    if (permission === 'denied') {
      recordGateEvent('notifications_denied', platform.os);
      return show('denied');
    }
    if (permission === 'default') return show('prompt');
    try {
      await syncSubscription(publicKey, account);
      recordGateEvent('notifications_granted', platform.os);
      show('ready');
    } catch (error) {
      console.error('[pwa] push subscription failed', error);
      // Hors connexion, un joueur déjà abonné garde son écran.
      if (subscribed && stateRef.current === 'ready') return;
      show('error');
    }
  }, [account, platform.os, publicKey, show, subscribed]);

  useEffect(() => {
    // La porte d'installation passe avant : rien à demander dans un onglet du navigateur.
    if (!isInstalled()) return undefined;
    queueMicrotask(check);
    // Retour des réglages du téléphone : on vérifie à nouveau.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  async function enable() {
    show('pending');
    let permission;
    try {
      permission = await Notification.requestPermission();
    } catch {
      return show('error');
    }
    if (permission !== 'granted' && permission !== 'denied') return show('prompt');
    await check();
  }

  if (state === 'ready') return children;

  /** @type {import('react').ReactNode} */
  let card;
  if (state === 'denied') {
    card = (
      <GateCard id="notifications-title" title={copy.deniedTitle} lead={copy.deniedLead}>
        <GateSteps steps={copy.denied[platform.os === 'ios' ? 'ios' : 'android']} />
        <button type="button" onClick={check} className={buttonClasses({ size: 'lg', className: 'mt-8 w-full' })}>
          {copy.retry}
        </button>
      </GateCard>
    );
  } else if (state === 'unsupported') {
    card = (
      <GateCard
        id="notifications-title"
        title={copy.unsupportedTitle}
        lead={platform.os === 'ios' && !platform.pushSupported ? copy.unsupportedIos : copy.unsupported}
      />
    );
  } else {
    const busy = state === 'pending' || state === 'checking';
    card = (
      <GateCard id="notifications-title" title={copy.title} lead={copy.lead}>
        {state === 'error' ? (
          <p role="alert" className="mt-6 rounded-[var(--radius-field)] bg-alert/10 p-4 text-sm font-medium text-alert">
            {copy.error}
          </p>
        ) : null}
        <button
          type="button"
          onClick={enable}
          disabled={busy}
          aria-busy={busy}
          className={buttonClasses({ size: 'lg', className: 'mt-8 w-full' })}
        >
          {busy ? copy.pending : copy.button}
        </button>
      </GateCard>
    );
  }

  return frame ? <GateFrame>{card}</GateFrame> : card;
}
