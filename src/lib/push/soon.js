import 'server-only';
import { after } from 'next/server';
import { deliverNotifications } from './deliver.js';

// Envoie la file des notifications APRÈS la réponse (le joueur n'attend pas l'envoi). Si
// l'envoi échoue ici, la tâche de la nuit reprend ce qui reste.

export function deliverSoon() {
  after(async () => {
    try {
      await deliverNotifications();
    } catch (error) {
      console.error(`[push] delivery failed: ${error instanceof Error ? error.message : error}`);
    }
  });
}
