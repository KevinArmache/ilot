import { resetPasswordAction } from '@/actions/account';
import { getTranslations } from '@/i18n/server';
import { AccountForm } from '@/components/account/account-form';
import { Button } from '@/components/ui/button';
import { AccountLink, AccountView } from '@/views/account-view';

export async function generateMetadata() {
  const { resetPassword } = (await getTranslations()).account;
  return { title: resetPassword.metaTitle, robots: { index: false, follow: false } };
}

// Better Auth renvoie ici depuis le lien de l'e-mail : ?token=… si le lien est valable,
// ?error=INVALID_TOKEN sinon.
/** @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function ResetPasswordPage({ searchParams }) {
  const [{ account }, params] = await Promise.all([getTranslations(), searchParams]);
  const { fields, resetPassword } = account;
  const token = typeof params.token === 'string' && !params.error ? params.token : '';

  if (!token) {
    return (
      <AccountView title={resetPassword.title} lead={resetPassword.invalidLink}>
        <Button href="/forgot-password" variant="secondary" className="w-full">
          {resetPassword.newLink}
        </Button>
      </AccountView>
    );
  }

  return (
    <AccountView
      title={resetPassword.title}
      lead={resetPassword.lead}
      footer={<AccountLink href="/sign-in" label={resetPassword.back} />}
    >
      <AccountForm
        action={resetPasswordAction}
        hidden={{ token }}
        copy={{ submit: resetPassword.submit, pending: resetPassword.pending }}
        fields={[
          {
            name: 'password',
            type: 'password',
            label: fields.newPassword,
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
  );
}
