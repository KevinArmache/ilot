import { fieldErrorClasses, hintClasses, labelClasses } from './field.js';

// Champ de formulaire du design system : libellé, contrôle, aide et erreur.
// L'aide et l'erreur sont hors du <label> (le nom du champ reste court pour les lecteurs
// d'écran) et reliées au contrôle par aria-describedby.

/**
 * @param {string} inputId
 * @param {{ hint?: string | null, error?: string | null }} parts
 * @returns {string | undefined}
 */
export function describedBy(inputId, { hint, error }) {
  return [hint ? `${inputId}-hint` : '', error ? `${inputId}-error` : ''].filter(Boolean).join(' ') || undefined;
}

/**
 * @param {{
 *   inputId: string,
 *   label: string,
 *   hint?: string | null,
 *   error?: string | null,
 *   className?: string,
 *   children: import('react').ReactNode,
 * }} props
 */
export function FormField({ inputId, label, hint, error, className, children }) {
  return (
    <div className={className}>
      <label htmlFor={inputId} className={labelClasses}>
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${inputId}-hint`} className={hintClasses}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${inputId}-error`} className={fieldErrorClasses}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
