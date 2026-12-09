import { loadTranslations } from '@/i18n/translations';

// Layout du panel d'administration (français, jamais indexé).
// Le <html> et le <body> viennent du root layout (src/app/layout.js).
export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return {
    title: { default: t.admin.meta.title, template: t.admin.meta.titleTemplate },
    robots: { index: false, follow: false, nocache: true },
  };
}

/** @param {{ children: import('react').ReactNode }} props */
export default function AdminLayout({ children }) {
  return (
    <div lang="fr" className="flex min-h-full flex-1 flex-col bg-white">
      {children}
    </div>
  );
}
