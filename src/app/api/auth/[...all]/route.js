import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/lib/auth';

// Routes Better Auth (/api/auth/*) : connexion par téléphone (joueurs),
// par e-mail et mot de passe (administrateurs). Aucune inscription par e-mail.
export const { GET, POST } = toNextJsHandler(auth);
