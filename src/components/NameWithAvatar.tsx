import { useState } from 'react';

/**
 * Identity colours for initials avatars: zinc and sky only (emerald, amber and red mean status), each at least 4.5:1
 * behind the white initials. The colour is a stable hash of the name, so a person keeps theirs on every page.
 */
const PALETTE = ['bg-zinc-700', 'bg-zinc-600', 'bg-zinc-500', 'bg-sky-700', 'bg-sky-800', 'bg-sky-900'];

/** `px` is the rendered size at the default 14 px root, for the image's width/height hints (no layout shift). */
const AVATAR_SIZES = {
  sm: { box: 'h-5 w-5 text-micro', px: 18 },
  md: { box: 'h-6 w-6 text-micro', px: 21 },
  lg: { box: 'h-9 w-9 text-sm', px: 32 },
  xl: { box: 'h-32 w-32 text-4xl', px: 112 },
} as const;

export type AvatarSize = keyof typeof AVATAR_SIZES;

/** First letter of the first two words (whole characters, so a name starting with an emoji stays readable). */
function initials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = (word: string | undefined) => (word ? Array.from(word)[0] : '');
  return (first(parts[0]) + first(parts[1])).toUpperCase();
}

function colorFor(name: string): string {
  let h = 0;
  for (const c of name || '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/**
 * The one avatar look: the person's picture, or their initials on an identity colour when there is no picture or it
 * fails to load (no third-party avatar service). Initials are decorative: show the name next to it, or pass `alt`
 * for the picture when the avatar stands alone.
 */
export function Avatar({
  name,
  imageUrl,
  size = 'md',
  alt = '',
  className = '',
}: {
  name: string | null | undefined;
  imageUrl?: string | null;
  size?: AvatarSize;
  /** Text alternative for the picture; leave empty when the name is shown next to it. */
  alt?: string;
  className?: string;
}) {
  // The picture that failed, so a new URL (a fresh upload) is tried again.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const s = AVATAR_SIZES[size];
  const display = (name || '').trim();

  if (imageUrl && failedSrc !== imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={alt}
        width={s.px}
        height={s.px}
        // Rows of small avatars in tables load as they scroll in; the big ones are above the fold.
        loading={size === 'sm' || size === 'md' ? 'lazy' : undefined}
        decoding="async"
        onError={() => setFailedSrc(imageUrl)}
        className={`${s.box} shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${s.box} ${colorFor(display || '—')} inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none text-white ${className}`}
    >
      {display ? initials(display) : '?'}
    </span>
  );
}

/**
 * A user's name next to their avatar (picture or initials). Use for USER / OWNER references (owner columns, the
 * signed-in user); Account/Profile rows stay plain.
 */
export default function NameWithAvatar({
  name,
  imageUrl,
  className = '',
  size = 'md',
}: {
  name: string | null | undefined;
  imageUrl?: string | null;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const display = (name || '').trim() || '—';
  return (
    <span className={`inline-flex min-w-0 items-center ${size === 'sm' ? 'gap-1.5' : 'gap-2'} ${className}`}>
      <Avatar name={display === '—' ? '' : display} imageUrl={imageUrl} size={size} />
      <span className={`truncate ${size === 'sm' ? 'text-xs' : 'text-sm'}`}>{display}</span>
    </span>
  );
}
