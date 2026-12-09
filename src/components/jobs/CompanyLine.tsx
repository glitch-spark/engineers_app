const TAG = 'rounded border border-zinc-200 px-1.5 text-xs font-normal text-muted dark:border-zinc-700';

/** The muted "Manual" tag next to a job's title: the job came from the team's manual sheet (scraped jobs get none). */
export function ManualTag() {
  return <span className={`ml-1.5 whitespace-nowrap ${TAG}`} title="Added from the team's manual sheet">Manual</span>;
}

/** "Company · Location", with a muted "Employer hidden" tag when the company is a reposter or aggregator
 * (a Workday relist, ClearanceJobs, Jobgether) whose real employer the source does not name. */
export default function CompanyLine({ company, location, employerHidden }: { company: string; location: string; employerHidden?: boolean }) {
  return (
    <>
      {company}
      {employerHidden && (
        <span className={`ml-1.5 ${TAG}`}
          title="Reposted by a job board or agency; the real employer is not named">Employer hidden</span>
      )}
      {company && location && ' · '}
      {location}
    </>
  );
}
