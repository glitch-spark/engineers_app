/** A field's validation message, under the field after a submit attempt. Link it from the field's `aria-describedby`
 *  only while it is shown (`describedBy`), so a screen reader reads it with the field. */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return <p id={id} className="mt-1 text-xs text-red-700 dark:text-red-400">{message}</p>;
}

/** `aria-describedby` from the ids that are present (undefined when none). */
export const describedBy = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;
