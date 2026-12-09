import { getTranslations } from '@/i18n/server';
import { IslandMark } from '@/components/site/island-mark';
import { RetryButton } from '@/components/pwa/retry-button';

// Page de secours du service worker : affichée quand une page ne peut pas être chargée.

export async function generateMetadata() {
  const { offline } = (await getTranslations()).pwa;
  return { title: offline.metaTitle, robots: { index: false, follow: false } };
}

export default async function OfflinePage() {
  const { offline } = (await getTranslations()).pwa;
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center px-5 py-16">
      <div className="w-full max-w-md text-center">
        <IslandMark className="mx-auto size-20" />
        <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-lagoon-deep">{offline.title}</h1>
        <p className="mt-3 leading-relaxed text-mist">{offline.lead}</p>
        <RetryButton label={offline.retry} />
      </div>
    </main>
  );
}
