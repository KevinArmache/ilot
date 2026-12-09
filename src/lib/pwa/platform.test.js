import { describe, expect, it } from 'vitest';
import { detectPlatform } from './platform.js';

const UA = {
  iphoneSafari17:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneSafari15:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  iphoneChrome16_3:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1',
  iphoneChrome17:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1',
  ipadAsMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  androidSamsung:
    'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 13; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  desktopEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
  desktopFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0',
};

describe('plateforme', () => {
  it('iPhone avec Safari : Partager → Sur l’écran d’accueil, notifications à partir d’iOS 16.4', () => {
    expect(detectPlatform(UA.iphoneSafari17)).toEqual({
      os: 'ios',
      browser: 'safari',
      iosVersion: 17.5,
      install: 'ios-share',
      pushSupported: true,
    });
    expect(detectPlatform(UA.iphoneSafari15)).toMatchObject({ install: 'ios-share', pushSupported: false });
  });

  it('iPhone avec Chrome : partage possible depuis iOS 16.4, sinon ouvrir dans Safari', () => {
    expect(detectPlatform(UA.iphoneChrome16_3)).toMatchObject({ browser: 'chrome', install: 'ios-open-safari' });
    expect(detectPlatform(UA.iphoneChrome17)).toMatchObject({ browser: 'chrome', install: 'ios-share' });
  });

  it('iPad qui se présente comme un Mac', () => {
    expect(detectPlatform(UA.ipadAsMac)).toMatchObject({ os: 'ios', install: 'ios-share', iosVersion: null });
  });

  it('Android : bouton Installer avec Chrome et Samsung Internet, pas avec Firefox', () => {
    expect(detectPlatform(UA.androidChrome)).toMatchObject({ os: 'android', browser: 'chrome', install: 'prompt' });
    expect(detectPlatform(UA.androidSamsung)).toMatchObject({ browser: 'samsung', install: 'prompt' });
    expect(detectPlatform(UA.androidFirefox)).toMatchObject({ browser: 'firefox', install: 'unsupported' });
  });

  it('ordinateur : Chrome et Edge installent, Firefox non', () => {
    expect(detectPlatform(UA.desktopChrome)).toMatchObject({ os: 'desktop', browser: 'chrome', install: 'prompt' });
    expect(detectPlatform(UA.desktopEdge)).toMatchObject({ browser: 'edge', install: 'prompt' });
    expect(detectPlatform(UA.desktopFirefox)).toMatchObject({ browser: 'firefox', install: 'unsupported' });
  });

  it('sans User-Agent', () => {
    expect(detectPlatform(null)).toMatchObject({ os: 'desktop', browser: 'other', install: 'unsupported' });
  });
});
