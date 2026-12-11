import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import Spinner from './Spinner';

const VARIANT = {
  primary: 'btn',
  accent: 'btn-accent',
  success: 'btn-success',
  danger: 'btn-danger',
  outline: 'btn-outline',
  icon: 'btn-icon',
} as const;

export type ButtonVariant = keyof typeof VARIANT;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary = the one main action; see docs/ui-ux-guidelines.md §4 for the others. */
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  /** While true: disabled, `aria-busy`, a spinner in place of `icon`, and `busyLabel` in place of the text. */
  busy?: boolean;
  /** "Saving…", "Deleting…" — the verb + "…" (the text stays when omitted). */
  busyLabel?: ReactNode;
  /** Leading icon (mark it `aria-hidden`). */
  icon?: ReactNode;
}

/** The shared button: one look per variant and a busy state that blocks a second click. */
const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', busy = false, busyLabel, icon, type = 'button', className, disabled, children, ...rest },
  ref,
) {
  const classes = [VARIANT[variant], size === 'sm' && variant !== 'icon' ? 'btn-sm' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Spinner size={size === 'sm' || variant === 'icon' ? 'xs' : 'sm'} /> : icon}
      {busy && busyLabel !== undefined ? busyLabel : children}
    </button>
  );
});

export default Button;
