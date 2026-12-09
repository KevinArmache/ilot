import { getTranslations } from '@/i18n/server';
import { MessageView } from '@/views/message-view';

export async function generateMetadata() {
  const t = await getTranslations();
  return { title: t.meta.notFound.title, robots: { index: false, follow: false } };
}

// Page 404 pour toute URL inconnue, dans la langue choisie.
export default async function NotFound() {
  const t = await getTranslations();
  return <MessageView title={t.notFound.title} body={t.notFound.body} backLabel={t.notFound.back} />;
}
