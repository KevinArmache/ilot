// Appareil et navigateur, d'après l'en-tête User-Agent : choisit les instructions des portes
// d'installation et de notifications (section 6.1). Module pur, testé ; le navigateur affine
// ensuite (événement beforeinstallprompt, Notification.permission).

/**
 * @typedef {'ios' | 'android' | 'desktop'} DeviceOs
 * @typedef {'safari' | 'chrome' | 'samsung' | 'edge' | 'firefox' | 'other'} Browser
 * @typedef {'ios-share' | 'ios-open-safari' | 'prompt' | 'unsupported'} InstallMethod
 * @typedef {{ os: DeviceOs, browser: Browser, iosVersion: number | null, install: InstallMethod, pushSupported: boolean }} Platform
 */

/** Version minimale d'iOS pour les notifications d'une application installée. */
export const IOS_PUSH_MIN_VERSION = 16.4;

/**
 * @param {string | null | undefined} userAgent
 * @returns {Platform}
 */
export function detectPlatform(userAgent) {
  const ua = userAgent ?? '';
  const iosMatch = /(?:iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/.exec(ua);
  // iPadOS se présente comme un Mac ; « Mobile/ » le trahit.
  const ipadAsMac = /Macintosh/.test(ua) && /Mobile\//.test(ua);
  const isIos = Boolean(iosMatch) || ipadAsMac;
  const isAndroid = /Android/i.test(ua);

  /** @type {Browser} */
  let browser = 'other';
  if (/SamsungBrowser\//.test(ua)) browser = 'samsung';
  else if (/Edg(?:e|A|iOS)?\//.test(ua)) browser = 'edge';
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = 'firefox';
  else if (/CriOS\/|Chrome\//.test(ua)) browser = 'chrome';
  else if (/Safari\//.test(ua) && /Version\//.test(ua)) browser = 'safari';

  if (isIos) {
    const iosVersion = iosMatch ? Number(`${iosMatch[1]}.${iosMatch[2]}`) : null;
    // Depuis iOS 16.4, Chrome et Edge sur iPhone savent aussi ajouter à l'écran d'accueil.
    const canShare =
      browser === 'safari' || ((browser === 'chrome' || browser === 'edge') && (iosVersion ?? 0) >= 16.4);
    return {
      os: 'ios',
      browser,
      iosVersion,
      install: canShare ? 'ios-share' : 'ios-open-safari',
      pushSupported: iosVersion === null || iosVersion >= IOS_PUSH_MIN_VERSION,
    };
  }

  const promptCapable = browser === 'chrome' || browser === 'samsung' || browser === 'edge';
  return {
    os: isAndroid ? 'android' : 'desktop',
    browser,
    iosVersion: null,
    install: promptCapable ? 'prompt' : 'unsupported',
    pushSupported: browser !== 'other' || !isAndroid,
  };
}
