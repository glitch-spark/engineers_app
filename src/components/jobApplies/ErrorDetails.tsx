/**
 * A failure said in plain words, with the raw backend or AI error folded behind a native "Details" disclosure (for
 * whoever has to report or debug it). `className` places the block; the summary is a real button for the keyboard.
 */
export default function ErrorDetails({
  message,
  details,
  className = '',
}: {
  message: string;
  /** The raw text (an error from the server or the AI); nothing to unfold when empty. */
  details?: string | null;
  className?: string;
}) {
  return (
    <div className={`text-xs text-red-700 dark:text-red-400 ${className}`}>
      <p>{message}</p>
      {details?.trim() && (
        <details className="mt-0.5">
          <summary className="cursor-pointer text-muted hover:text-body">Details</summary>
          <p className="mt-1 max-w-[20rem] whitespace-pre-wrap font-mono text-micro text-muted [overflow-wrap:anywhere]">{details}</p>
        </details>
      )}
    </div>
  );
}
