import { redirect } from 'next/navigation';
import { signUpAction } from '@/actions/account';
import { getSession } from '@/lib/dal';
import { getTranslations } from '@/i18n/server';
import { AccountForm } from '@/components/account/account-form';
import { PwaGate } from '@/components/pwa/pwa-gate';
import { AccountLink, AccountView } from '@/views/account-view';

export async function generateMetadata() {
  const { signUp } = (await getTranslations()).account;
  return {
    title: signUp.metaTitle,
    description: signUp.metaDescription,
    alternates: { canonical: '/sign-up' },
    openGraph: { title: signUp.metaTitle, description: signUp.metaDescription, url: '/sign-up' },
    twitter: { title: signUp.metaTitle, description: signUp.metaDescription },
  };
}

export default async function SignUpPage() {
  if (await getSession()) redirect('/island');
  const { account } = await getTranslations();
  const { fields, signUp } = account;
  return (
    <PwaGate>
      <AccountView
        title={signUp.title}
        lead={signUp.lead}
        footer={<AccountLink question={signUp.haveAccount} href="/sign-in" label={signUp.signInLink} />}
      >
        <AccountForm
          action={signUpAction}
          copy={{ submit: signUp.submit, pending: signUp.pending }}
          fields={[
            { name: 'email', type: 'email', label: fields.email, autoComplete: 'email', maxLength: 254 },
            {
              name: 'password',
              type: 'password',
              label: fields.password,
              hint: fields.passwordHint,
              autoComplete: 'new-password',
              minLength: 10,
              maxLength: 128,
            },
            {
              name: 'passwordConfirmation',
              type: 'password',
              label: fields.passwordConfirmation,
              autoComplete: 'new-password',
              minLength: 10,
              maxLength: 128,
            },
          ]}
        />
      </AccountView>
    </PwaGate>
  );
}
