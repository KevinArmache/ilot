import { redirect } from 'next/navigation';
import { signInAction } from '@/actions/account';
import { getSession } from '@/lib/dal';
import { safeReturnPath } from '@/lib/return-path';
import { getTranslations } from '@/i18n/server';
import { AccountForm } from '@/components/account/account-form';
import { PwaGate } from '@/components/pwa/pwa-gate';
import { AccountLink, AccountView } from '@/views/account-view';

export async function generateMetadata() {
  const { signIn } = (await getTranslations()).account;
  return {
    title: signIn.metaTitle,
    description: signIn.metaDescription,
    alternates: { canonical: '/sign-in' },
    openGraph: { title: signIn.metaTitle, description: signIn.metaDescription, url: '/sign-in' },
    twitter: { title: signIn.metaTitle, description: signIn.metaDescription },
  };
}

/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function SignInPage({ searchParams }) {
  const [{ account }, params] = await Promise.all([getTranslations(), searchParams]);
  const next = safeReturnPath(params.next);
  if (await getSession()) redirect(next ?? '/island');
  const { fields, signIn } = account;
  return (
    <PwaGate>
      <AccountView
        title={signIn.title}
        lead={signIn.lead}
        footer={
          <>
            <AccountLink href="/forgot-password" label={signIn.forgot} />
            <AccountLink question={signIn.noAccount} href="/sign-up" label={signIn.signUpLink} />
          </>
        }
      >
        <AccountForm
          action={signInAction}
          hidden={next ? { next } : {}}
          notice={params.reset === '1' ? signIn.resetDone : undefined}
          copy={{ submit: signIn.submit, pending: signIn.pending }}
          fields={[
            { name: 'email', type: 'email', label: fields.email, autoComplete: 'email', maxLength: 254 },
            {
              name: 'password',
              type: 'password',
              label: fields.password,
              autoComplete: 'current-password',
              maxLength: 128,
            },
          ]}
        />
      </AccountView>
    </PwaGate>
  );
}
