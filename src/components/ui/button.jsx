import Link from 'next/link';

// Bouton du design system. Rend un <Link> si href est fourni, sinon un <button>.
// - primary : pilule corail (action principale : déposer)
// - secondary : contour lagon
// - quiet : lien discret
const base =
  'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background-color,color,border-color,box-shadow] duration-200 ease-out disabled:cursor-not-allowed disabled:opacity-60 active:translate-y-px';

const variants = {
  primary: 'bg-coral text-white shadow-[0_10px_30px_-12px_rgb(255_122_89/0.8)] hover:bg-coral-deep',
  secondary: 'border border-lagoon/30 bg-white/70 text-lagoon-deep backdrop-blur hover:border-lagoon hover:bg-white',
  quiet: 'text-mist underline-offset-4 hover:text-ink hover:underline',
};

const sizes = {
  sm: 'h-10 px-4 text-sm',
  md: 'h-12 px-6 text-[0.95rem]',
  lg: 'h-14 px-8 text-base',
};

/**
 * @param {{ variant?: keyof typeof variants, size?: keyof typeof sizes, className?: string }} [options]
 * @returns {string}
 */
export function buttonClasses({ variant = 'primary', size = 'md', className = '' } = {}) {
  const sizeClass = variant === 'quiet' ? '' : sizes[size];
  return [base, variants[variant], sizeClass, className].filter(Boolean).join(' ');
}

/**
 * @param {{
 *   href?: string,
 *   variant?: keyof typeof variants,
 *   size?: keyof typeof sizes,
 *   className?: string,
 *   children: import('react').ReactNode,
 * } & Omit<import('react').ButtonHTMLAttributes<HTMLButtonElement>, 'children'>} props
 */
export function Button({ href, variant, size, className, children, ...props }) {
  const classes = buttonClasses({ variant, size, className });
  if (href) {
    return (
      <Link href={href} className={classes}>
        {children}
      </Link>
    );
  }
  return (
    <button className={classes} {...props}>
      {children}
    </button>
  );
}
