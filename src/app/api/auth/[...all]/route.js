import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/lib/auth';

// Routes Better Auth (/api/auth/*) : inscription, connexion par e-mail et mot de passe,
// confirmation de l'adresse et nouveau mot de passe.
export const { GET, POST } = toNextJsHandler(auth);
