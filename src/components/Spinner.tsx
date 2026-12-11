/** Sizes map to static class names so Tailwind keeps them (no `spinner-${size}` string building). */
const SIZE = {
  xs: 'spinner-xs',
  sm: 'spinner-sm',
  md: 'spinner-md',
  lg: 'spinner-lg',
} as const;

export type SpinnerSize = keyof typeof SIZE;

/**
 * The one busy indicator: a ring drawn in `currentColor` (so it takes the colour of the button or text around it).
 * Decorative: whatever shows it must say what is happening (`aria-busy` + label on a button, or `LoadingState`).
 */
export default function Spinner({ size = 'sm', className = '' }: { size?: SpinnerSize; className?: string }) {
  return <span aria-hidden="true" className={`spinner ${SIZE[size]}${className ? ` ${className}` : ''}`} />;
}
