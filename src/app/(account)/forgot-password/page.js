import { forgotPasswordAction } from '@/actions/account';
import { getTranslations } from '@/i18n/server';
import { AccountForm } from '@/components/account/account-form';
import { AccountLink, AccountView } from '@/views/account-view';

export async function generateMetadata() {
  const { forgotPassword } = (await getTranslations()).account;
  return { title: forgotPassword.metaTitle, robots: { index: false, follow: false } };
}

export default async function ForgotPasswordPage() {
  const { account } = await getTranslations();
  const { fields, forgotPassword } = account;
  return (
    <AccountView
      title={forgotPassword.title}
      lead={forgotPassword.lead}
      footer={<AccountLink href="/sign-in" label={forgotPassword.back} />}
    >
      <AccountForm
        action={forgotPasswordAction}
        copy={{ submit: forgotPassword.submit, pending: forgotPassword.pending }}
        fields={[{ name: 'email', type: 'email', label: fields.email, autoComplete: 'email', maxLength: 254 }]}
      />
    </AccountView>
  );
}
