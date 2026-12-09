'use client';

import { useEffect, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { GateCard, GateSteps } from './gate-card';
import { isInstalled, recordGateEvent } from './device';

/**
 * @typedef {object} InstallCopy
 * @property {string} title
 * @property {string} lead
 * @property {string} button
 * @property {string} done
 * @property {string} stepsTitle
 * @property {string[]} iosShare
 * @property {string} iosOpenSafari
 * @property {string[]} prompt
 * @property {string[]} desktop
 * @property {string} desktopNote
 * @property {string} unsupported
 */

/** Icône « Partager » de Safari (carré et flèche vers le haut). */
function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="ml-1 inline size-5 align-[-4px] text-lagoon">
      <path
        d="M12 3v12M7.5 7.5 12 3l4.5 4.5M7 11H5.5A1.5 1.5 0 0 0 4 12.5v7A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H17"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Porte d'installation (section 6.1) : instructions adaptées à l'appareil, bouton Installer
 * quand le navigateur le propose (beforeinstallprompt). L'écran est masqué en CSS dès que
 * l'application tourne en mode installé.
 *
 * @param {{ platform: import('@/lib/pwa/platform').Platform, copy: InstallCopy }} props
 */
export function InstallScreen({ platform, copy }) {
  const [deferred, setDeferred] = useState(/** @type {(Event & { prompt: () => Promise<void> }) | null} */ (null));
  const [done, setDone] = useState(false);

  useEffect(() => {
    recordGateEvent(isInstalled() ? 'installed' : 'install_shown', platform.os);
    /** @param {Event} event */
    const onPrompt = (event) => {
      event.preventDefault();
      setDeferred(/** @type {Event & { prompt: () => Promise<void> }} */ (event));
    };
    const onInstalled = () => {
      setDeferred(null);
      setDone(true);
      recordGateEvent('installed', platform.os);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [platform.os]);

  /** @type {import('react').ReactNode[]} */
  let steps = [];
  if (platform.install === 'ios-share') {
    steps = copy.iosShare.map((step, index) =>
      index === 0 ? (
        <>
          {step}
          <ShareIcon />
        </>
      ) : (
        step
      ),
    );
  } else if (platform.install === 'prompt') {
    steps = platform.os === 'desktop' ? copy.desktop : copy.prompt;
  }

  return (
    <GateCard id="install-title" title={copy.title} lead={copy.lead}>
      {done ? (
        <p role="status" className="mt-6 rounded-[var(--radius-field)] bg-palm/10 p-4 text-sm font-medium text-ink">
          {copy.done}
        </p>
      ) : (
        <>
          {platform.install === 'prompt' && deferred ? (
            <button
              type="button"
              onClick={async () => {
                await deferred.prompt();
                setDeferred(null);
              }}
              className={buttonClasses({ size: 'lg', className: 'mt-6 w-full' })}
            >
              {copy.button}
            </button>
          ) : null}
          {steps.length ? <GateSteps title={copy.stepsTitle} steps={steps} /> : null}
          {platform.install === 'ios-open-safari' ? (
            <p className="mt-6 text-sm leading-relaxed text-ink">{copy.iosOpenSafari}</p>
          ) : null}
          {platform.install === 'unsupported' ? (
            <p className="mt-6 text-sm leading-relaxed text-ink">{copy.unsupported}</p>
          ) : null}
          {platform.os === 'desktop' ? (
            <p className="mt-6 text-xs leading-relaxed text-mist">{copy.desktopNote}</p>
          ) : null}
        </>
      )}
    </GateCard>
  );
}
