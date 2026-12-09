// Classes des champs de formulaire du design system (partagées par tous les formulaires).

export const labelClasses = 'block text-sm font-medium text-ink';

// Sans marge ni arrondi, pour les champs accolés à un préfixe (indicatif téléphonique).
export const fieldControlClasses =
  'block h-12 w-full border border-line bg-white px-4 text-base text-ink placeholder:text-mist/60 focus:border-lagoon focus:ring-2 focus:ring-lagoon/20 focus:outline-none aria-invalid:border-alert aria-invalid:ring-alert/20 disabled:bg-foam';

export const fieldClasses = `mt-2 rounded-[var(--radius-field)] ${fieldControlClasses}`;

export const hintClasses = 'mt-1.5 block text-xs leading-relaxed font-normal text-mist';

export const fieldErrorClasses = 'mt-1.5 block text-xs leading-relaxed font-medium text-alert';

export const alertClasses = 'rounded-[var(--radius-field)] border border-alert/40 bg-alert/5 p-3 text-sm text-ink';

export const noticeClasses =
  'rounded-[var(--radius-field)] border border-palm/30 bg-palm/5 p-4 text-sm leading-relaxed text-ink';
