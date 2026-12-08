import type { JobsSettings } from '../../api/endpoints';

/** One-line summary of how the Jobs page is set up; "Change…" opens the drawer. */
export default function SettingsBar({
  settings,
  profileCount,
  modelLabel = 'default',
  onChange,
}: {
  settings: JobsSettings;
  profileCount: number;
  modelLabel?: string;
  onChange: () => void;
}) {
  const n = settings.accountIds.length;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
      {n === 0 ? (
        <>
          <span className="font-medium text-red-600 dark:text-red-400">Choose at least one profile</span>
          <button type="button" className="text-sm font-medium text-sky-700 hover:underline dark:text-sky-400" onClick={onChange}>Pick profiles</button>
        </>
      ) : (
        <span>Working as {n} of {profileCount} profiles</span>
      )}
      <span>· Resume {modelLabel}</span>
      <span>· Prompt Auto-picked per job</span>
      <span>· Fixed resume if match ≥ {settings.minMatch}</span>
      <button type="button" className="btn-outline btn-sm" onClick={onChange}>Change…</button>
    </div>
  );
}
