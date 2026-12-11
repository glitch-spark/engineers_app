/**
 * File System Access API helpers. On Chromium browsers we cache one
 * `FileSystemDirectoryHandle` per session so multiple downloads write
 * directly to the user-picked folder without re-prompting.
 *
 * Falls back gracefully where the API isn't available (Firefox/Safari);
 * callers feature-detect via `isFsaSupported()`.
 */

type DirHandle = {
  // Just the bits we use; FileSystemDirectoryHandle isn't in standard libdom.
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirHandle>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (data: Blob | ArrayBuffer | Uint8Array) => Promise<void>; close: () => Promise<void> }>;
  }>;
  removeEntry?: (name: string, opts?: { recursive?: boolean }) => Promise<void>;
  name: string;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
};

export type DownloadDirHandle = DirHandle;

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: {
      mode?: 'read' | 'readwrite';
      startIn?: 'documents' | 'downloads' | 'desktop' | 'music' | 'pictures' | 'videos' | DirHandle;
      id?: string;
    }) => Promise<DirHandle>;
  }
}

let cached: DirHandle | null = null;
const listeners = new Set<() => void>();

/** Every change of the cached folder (picked, forgotten, found stale) is announced to the subscribers. */
function setCached(next: DirHandle | null): void {
  if (cached === next) return;
  cached = next;
  for (const listener of listeners) listener();
}

export function isFsaSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

/** Outcome of a picker invocation — lets the caller distinguish user
 *  cancel from a Chrome "blocked system folder" rejection so the UI can
 *  surface the right hint. `no-gesture`: the picker can't open without a click
 *  (an automatic download); callers fall back to a normal download. */
export type PickError = 'cancelled' | 'blocked' | 'unsupported' | 'dead' | 'no-gesture' | null;
let lastError: PickError = null;
/** The last `getDownloadDir()` outcome. Prefer `pickDownloadDir()`, which returns it with the handle. */
export function lastPickError(): PickError { return lastError; }

/** Why `showDirectoryPicker` rejected: the user pressed Cancel (AbortError), the call had no click behind it
 *  (SecurityError), or Chrome refused a protected folder. */
export function classifyPickError(err: unknown): Exclude<PickError, 'unsupported' | 'dead' | null> {
  const name = (err as { name?: string })?.name ?? '';
  const msg = String((err as { message?: string })?.message || err);
  if (/system files|not allowed/i.test(msg)) return 'blocked';
  if (name === 'SecurityError') return 'no-gesture';
  return 'cancelled';
}

async function _ensurePermission(handle: DirHandle): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;
  let p = await handle.queryPermission({ mode: 'readwrite' });
  if (p !== 'granted') {
    p = await handle.requestPermission({ mode: 'readwrite' });
    if (p !== 'granted') return false;
  }
  return true;
}

/** Active liveness probe — queryPermission can return 'granted' on a
 *  handle whose backing folder was moved/deleted/replaced on disk
 *  ("state had changed since it was read from disk"). The only reliable
 *  test is to perform an actual op against the filesystem. We create +
 *  remove a tiny marker subdirectory; any throw means the handle is dead. */
async function _probeAlive(handle: DirHandle): Promise<boolean> {
  const probeName = '.engineer-probe';
  try {
    const sub = await handle.getDirectoryHandle(probeName, { create: true });
    if (handle.removeEntry) {
      await handle.removeEntry(probeName, { recursive: true }).catch(() => { /* ignore */ });
    }
    return !!sub;
  } catch {
    return false;
  }
}

export type PickResult = { dir: DirHandle | null; error: PickError };

async function resolveDir(): Promise<PickResult> {
  if (!isFsaSupported()) return { dir: null, error: 'unsupported' };
  if (cached) {
    const handle = cached;
    const permOk = await _ensurePermission(handle).catch(() => false);
    const alive = permOk && await _probeAlive(handle);
    if (alive) return { dir: handle, error: null };
    if (cached === handle) setCached(null); // stale — fall through to re-prompt
  }
  let handle: DirHandle;
  try {
    handle = await window.showDirectoryPicker!({
      mode: 'readwrite',
      startIn: 'documents',
      id: 'engineer-resume-downloads',
    });
  } catch (err) {
    return { dir: null, error: classifyPickError(err) };
  }
  // Probe the freshly-picked folder too — user can re-pick a folder
  // that was deleted but still appears in the OS dialog cache.
  if (!(await _probeAlive(handle))) return { dir: null, error: 'dead' };
  setCached(handle);
  return { dir: handle, error: null };
}

// Two quick downloads share one picker instead of opening a second one (which Chrome rejects as "already active").
let inflight: Promise<PickResult> | null = null;

/** The folder to save into, with the outcome: the cached folder if it still works, else the picker (once per
 *  session). Concurrent calls share one picker. Needs a click behind it when the picker has to open. */
export function pickDownloadDir(): Promise<PickResult> {
  if (!inflight) {
    inflight = resolveDir().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/** Get the cached directory handle, prompting once per session if needed.
 *  Verifies the cached handle is still usable on each call — the OS can
 *  invalidate it between sessions (folder moved, deleted, perms revoked),
 *  which triggers the "state had changed" InvalidStateError when writing.
 *  Chrome refuses certain system folders (Downloads, Desktop, drive roots,
 *  etc.) with a "contains system files" error. We classify so the caller
 *  can show a clear hint instead of failing silently. */
export async function getDownloadDir(): Promise<DirHandle | null> {
  const { dir, error } = await pickDownloadDir();
  lastError = error;
  return dir;
}

/** The folder picked earlier in this session, if it can still be written without asking (for automatic downloads,
 *  which have no click to open a picker or a permission prompt). Never opens the picker. */
export async function cachedDownloadDir(): Promise<DirHandle | null> {
  const handle = cached;
  if (!handle || !isFsaSupported()) return null;
  const permission = handle.queryPermission
    ? await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied' as const)
    : 'granted';
  if (permission !== 'granted') return null;
  if (await _probeAlive(handle)) return handle;
  if (cached === handle) setCached(null);
  return null;
}

export function resetDownloadDir(): void {
  setCached(null);
}

export function cachedDirName(): string | null {
  return cached?.name ?? null;
}

/** Called whenever the cached folder changes (picked, forgotten, found stale). Returns the unsubscribe. */
export function subscribeDownloadDir(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Write `data` to `<dir>/<path>/<filename>`. `path` may contain multiple
 *  segments separated by '/' (e.g. "ProfileName/CompanyName") — each
 *  segment is created if missing. */
export async function writeToFolder(
  dir: DirHandle,
  path: string,
  filename: string,
  data: Blob,
): Promise<void> {
  const segments = path.split('/').map((s) => s.trim()).filter(Boolean);
  let cur = dir;
  for (const seg of segments) {
    cur = await cur.getDirectoryHandle(seg, { create: true });
  }
  const file = await cur.getFileHandle(filename, { create: true });
  const stream = await file.createWritable();
  await stream.write(data);
  await stream.close();
}

/** True if the error is the FSA stale-handle / missing-entry family that
 *  a re-prompt can recover from. Chrome wording: "An operation that
 *  depends on state cached in an interface object was made but the state
 *  had changed since it was read from disk." */
export function isStaleHandleError(err: unknown): boolean {
  const name = (err as { name?: string })?.name || '';
  const msg = String((err as { message?: string })?.message || err || '');
  return (
    name === 'InvalidStateError' ||
    name === 'NotFoundError' ||
    name === 'NotAllowedError' ||
    /state had changed|cached in an interface object|no longer exists|not found/i.test(msg)
  );
}

/** Resilient write — verifies handle, writes, and on stale-state error
 *  resets the cached handle, re-prompts the user, and retries once.
 *  Callers should pass a getter that re-resolves the dir each attempt. */
export async function writeToFolderResilient(
  path: string,
  filename: string,
  data: Blob,
): Promise<DirHandle | null> {
  let dir = await getDownloadDir();
  if (!dir) return null;
  try {
    await writeToFolder(dir, path, filename, data);
    return dir;
  } catch (err) {
    if (!isStaleHandleError(err)) throw err;
    resetDownloadDir();
    dir = await getDownloadDir();
    if (!dir) return null;
    await writeToFolder(dir, path, filename, data);
    return dir;
  }
}
