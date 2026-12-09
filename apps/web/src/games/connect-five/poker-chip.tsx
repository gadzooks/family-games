/** The ring of a poker chip, as printed on the board's free corners: notched edge, inner ring. */
export function PokerChip({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={className}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <circle cx="20" cy="20" r="16" strokeWidth="5" strokeDasharray="5.03 3.35" />
      <circle cx="20" cy="20" r="10.5" strokeWidth="1.6" />
    </svg>
  );
}
