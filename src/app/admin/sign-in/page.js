import { loadTranslations } from '@/i18n/translations';
import { SITE_NAME } from '@/lib/site';
import { IslandMark } from '@/components/site/island-mark';
import { SignInForm } from '@/components/admin/sign-in-form';

export async function generateMetadata() {
  const t = await loadTranslations('fr');
  return { title: t.admin.signIn.metaTitle };
}

export default async function AdminSignInPage() {
  const { signIn } = (await loadTranslations('fr')).admin;
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-foam px-5 py-16">
      <div className="w-full max-w-sm">
        <p className="flex items-center gap-2 text-lg font-bold text-lagoon-deep">
          <IslandMark className="size-8" />
          {SITE_NAME}
        </p>
        <h1 className="mt-8 text-3xl font-extrabold tracking-tight text-lagoon-deep sm:text-4xl">{signIn.title}</h1>
        <p className="mt-3 text-sm text-mist">{signIn.lead}</p>
        <div className="mt-10">
          <SignInForm
            copy={{ email: signIn.email, password: signIn.password, submit: signIn.submit, pending: signIn.pending }}
          />
        </div>
      </div>
    </main>
  );
}
