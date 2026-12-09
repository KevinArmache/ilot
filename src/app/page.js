import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { getSiteUrl, SITE_NAME } from '@/lib/site';
import { HomeView } from '@/views/home-view';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return {
    title: { absolute: t.meta.home.title },
    description: t.meta.home.description,
    alternates: { canonical: '/' },
    openGraph: {
      title: t.meta.home.title,
      description: t.meta.home.description,
      url: '/',
    },
    twitter: {
      title: t.meta.home.title,
      description: t.meta.home.description,
    },
  };
}

export default async function HomePage() {
  const locale = await getLocale();
  const t = await loadTranslations(locale);
  const siteUrl = getSiteUrl();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    url: siteUrl,
    name: SITE_NAME,
    description: t.meta.home.description,
    inLanguage: locale,
  };
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <HomeView locale={locale} t={t} />
    </>
  );
}
