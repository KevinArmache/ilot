import { PwaGate } from '@/components/pwa/pwa-gate';

// Tous les écrans du joueur passent par les portes d'installation et de notifications.

/** @param {{ children: import('react').ReactNode }} props */
export default function PlayerLayout({ children }) {
  return (
    <PwaGate notifications frame>
      {children}
    </PwaGate>
  );
}
