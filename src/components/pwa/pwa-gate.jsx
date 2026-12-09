import { headers } from 'next/headers';
import { getTranslations } from '@/i18n/server';
import { getSession } from '@/lib/dal';
import { gatesEnabled, notificationPublicKey } from '@/lib/pwa/gates';
import { detectPlatform } from '@/lib/pwa/platform';
import { hasPushSubscription } from '@/lib/push/subscriptions';
import { GateFrame } from './gate-card';
import { InstallScreen } from './install-screen';
import { NotificationGate } from './notification-gate';

/**
 * Portes d'entrée obligatoires (D9, section 6.1). D'abord l'installation : tant que l'application
 * ne tourne pas en mode installé, l'écran d'aide remplace la page (choix fait en CSS, sans
 * attendre JavaScript). Ensuite, pour un joueur connecté, les notifications.
 *
 * @param {{ notifications?: boolean, frame?: boolean, children: import('react').ReactNode }} props
 */
export async function PwaGate({ notifications = false, frame = false, children }) {
  if (!gatesEnabled()) return children;

  const [requestHeaders, t, session] = await Promise.all([
    headers(),
    getTranslations(),
    notifications ? getSession() : null,
  ]);
  const platform = detectPlatform(requestHeaders.get('user-agent'));

  let content = children;
  const publicKey = notifications && session ? notificationPublicKey() : null;
  if (session && publicKey) {
    content = (
      <NotificationGate
        publicKey={publicKey}
        account={session.user.id}
        subscribed={await hasPushSubscription(session.user.id)}
        platform={platform}
        copy={t.pwa.notifications}
        frame={frame}
      >
        {children}
      </NotificationGate>
    );
  }

  const install = <InstallScreen platform={platform} copy={t.pwa.install} />;
  return (
    <>
      <div className="contents installed:hidden">{frame ? <GateFrame>{install}</GateFrame> : install}</div>
      <div className="hidden installed:contents">{content}</div>
    </>
  );
}
