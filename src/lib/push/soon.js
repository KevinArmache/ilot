import 'server-only';
import { after } from 'next/server';
import { deliverNotifications } from './deliver.js';
import { deliverNotificationEmails } from './email.js';

// Envoie la file des notifications (appareils, puis e-mails) APRÈS la réponse : le joueur
// n'attend pas l'envoi. Si l'envoi échoue ici, la tâche de la nuit reprend ce qui reste.

export function deliverSoon() {
  after(async () => {
    try {
      await deliverNotifications();
    } catch (error) {
      console.error(`[push] delivery failed: ${error instanceof Error ? error.message : error}`);
    }
    try {
      await deliverNotificationEmails();
    } catch (error) {
      console.error(`[email] notification delivery failed: ${error instanceof Error ? error.message : error}`);
    }
  });
}
