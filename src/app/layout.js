import './globals.css';

import { fontVariables } from './fonts';
import { locales, ogLocales } from '@/i18n/config';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { APP_LABEL, getSiteUrl, SITE_NAME, THEME_COLOR } from '@/lib/site';
import { ServiceWorker } from '@/components/pwa/service-worker';

// La langue vient du cookie de préférence : les pages sont rendues à chaque requête.
export const instant = false;

export async function generateMetadata() {
  const locale = await getLocale();
  const t = await loadTranslations(locale);
  return {
    metadataBase: new URL(getSiteUrl()),
    title: {
      default: t.meta.home.title,
      template: t.meta.titleTemplate,
    },
    description: t.meta.home.description,
    applicationName: APP_LABEL,
    creator: SITE_NAME,
    formatDetection: { telephone: false, email: false, address: false },
    appleWebApp: { capable: true, title: APP_LABEL, statusBarStyle: 'default' },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: ogLocales[locale],
      alternateLocale: locales.filter((code) => code !== locale).map((code) => ogLocales[code]),
    },
    twitter: { card: 'summary_large_image' },
  };
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: THEME_COLOR,
  colorScheme: 'light',
};

/** @param {{ children: import('react').ReactNode }} props */
export default async function RootLayout({ children }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${fontVariables} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-foam text-ink">
        {children}
        <ServiceWorker enabled={process.env.NODE_ENV === 'production'} />
      </body>
    </html>
  );
}
