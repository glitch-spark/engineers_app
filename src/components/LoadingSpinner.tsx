import Spinner from './Spinner';

interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  color?: 'primary' | 'white' | 'gray';
  text?: string;
  className?: string;
}

/** Ring colour of a standalone spinner (inside a button the ring takes the button's text colour instead). */
const RING = {
  primary: 'text-sky-600 dark:text-sky-400',
  white: 'text-white',
  gray: 'text-zinc-500 dark:text-zinc-400',
};

const LABEL = {
  primary: 'text-sky-700 dark:text-sky-400',
  white: 'text-white',
  gray: 'text-zinc-500 dark:text-zinc-400',
};

/** A labelled loading indicator (`role="status"`). New code uses `LoadingState` from `./states`. */
export default function LoadingSpinner({
  size = 'md',
  color = 'primary',
  text,
  className = ''
}: LoadingSpinnerProps) {
  return (
    <div role="status" className={`flex items-center justify-center gap-3 ${className}`}>
      <Spinner size={size} className={RING[color]} />
      {text ? (
        <span className={`text-sm ${LABEL[color]} font-medium`}>
          {text}
        </span>
      ) : (
        <span className="sr-only">Loading…</span>
      )}
    </div>
  );
}

export function SkeletonCard({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`animate-pulse skeleton h-32 ${className}`} />
  );
}

export function SkeletonText({ lines = 1, className = '' }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="h-4 skeleton animate-pulse"
          style={{ width: i === lines - 1 ? '60%' : '100%' }}
        />
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 5, className = '' }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`space-y-3 ${className}`}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center space-x-4">
          <div className="h-4 skeleton animate-pulse w-1/4" />
          <div className="h-4 skeleton animate-pulse w-1/3" />
          <div className="h-4 skeleton animate-pulse w-1/4" />
          <div className="h-4 skeleton animate-pulse w-1/6" />
        </div>
      ))}
    </div>
  );
}
