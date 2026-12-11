/**
 * Pastille d'un mouvement : flèche qui entre (dépôt) ou qui sort (retrait). Décorative, le libellé
 * est toujours écrit à côté.
 *
 * @param {{ deposit: boolean, muted?: boolean }} props
 */
export function PaymentKindIcon({ deposit, muted = false }) {
  const tone = muted ? 'bg-line/60 text-mist' : deposit ? 'bg-palm/10 text-palm' : 'bg-lagoon/10 text-lagoon';
  return (
    <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-full ${tone}`}>
      <svg
        viewBox="0 0 20 20"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {deposit ? <path d="M10 4v12M5 11l5 5 5-5" /> : <path d="M10 16V4M5 9l5-5 5 5" />}
      </svg>
    </span>
  );
}
