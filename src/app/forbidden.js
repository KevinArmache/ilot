import { getTranslations } from '@/i18n/server';
import { MessageView } from '@/views/message-view';

// Réponse 403 (forbidden()) : par exemple un compte `user` qui ouvre /admin.
export default async function Forbidden() {
  const t = await getTranslations();
  return <MessageView title={t.forbidden.title} body={t.forbidden.body} backLabel={t.forbidden.back} />;
}
