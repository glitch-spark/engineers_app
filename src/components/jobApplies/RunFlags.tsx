import type { JobApplyRow } from '../../api/endpoints';
import { ROW_STATUS_LABEL, TONE_CLASS, gateChip } from './format';

/** Why a job is held back: a failed read, a gate that failed (per profile too), or one still being read. */
export default function RunFlags({ row, profileNames }: { row: JobApplyRow; profileNames: Record<string, string> }) {
  if (row.status === 'fetch_failed' || row.status === 'llm_failed') {
    return (
      <span className="badge-danger" title={row.statusReason ?? undefined}>
        {ROW_STATUS_LABEL[row.status]}
      </span>
    );
  }
  if (row.status === 'pending' || row.status === 'fetched') return <span className="hint">{ROW_STATUS_LABEL[row.status]}…</span>;
  const chips = row.gates.map(gateChip).filter((c): c is NonNullable<typeof c> => c !== null);
  for (const pg of row.profileGates) {
    for (const g of pg.gates) {
      if (g.result === 'fail') {
        chips.push({
          label: `${profileNames[pg.accountId] ?? 'Profile'}: ${g.name === 'workAuth' ? 'work auth' : 'location'}`,
          tone: 'fail',
          title: g.reason,
        });
      }
    }
  }
  if (chips.length === 0) return <span className="hint">—</span>;
  return (
    <ul className="flex flex-wrap gap-1">
      {chips.map((c, i) => (
        <li key={i} className={TONE_CLASS[c.tone]} title={c.title}>
          {c.label}
        </li>
      ))}
    </ul>
  );
}
