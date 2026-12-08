/** "Company · Location", with a muted "Employer hidden" tag when the company is a reposter or aggregator
 * (a Workday relist, ClearanceJobs, Jobgether) whose real employer the source does not name. */
export default function CompanyLine({ company, location, employerHidden }: { company: string; location: string; employerHidden?: boolean }) {
  return (
    <>
      {company}
      {employerHidden && (
        <span className="ml-1.5 rounded border border-zinc-200 px-1 py-px align-[1px] text-[11px] text-muted dark:border-zinc-700"
          title="Reposted by a job board or agency; the real employer is not named">Employer hidden</span>
      )}
      {company && location && ' · '}
      {location}
    </>
  );
}
