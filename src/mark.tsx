const MARK_PATH =
  "M15 13H86.4V85H31.7L41.2 75.7H75.7V22H15Z M15 33H66.2L56.7 43.7H15Z M15 53.7H46L37.6 62.6H25.5V69.7L15 83Z";

export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
      <path fill="#C2B39C" d={MARK_PATH} />
    </svg>
  );
}
