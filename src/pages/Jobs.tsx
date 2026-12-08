import { useState } from 'react';
import useSWR from 'swr';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { listJobDays } from '../api/endpoints';
import { useAuth } from '../auth/useAuth';
import AddJobDialog from '../components/jobs/AddJobDialog';
import AllJobs from '../components/jobScraper/AllJobs';
import { useDiscardGuard } from '../components/jobScraper/useDiscardGuard';
import ScraperControls from '../components/jobScraper/ScraperControls';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import SidePanel from '../components/SidePanel';
import Tabs from '../components/Tabs';
import { dayLabel } from '../lib/jobsDay';

const HEADERS = ['Day', 'Scraped', 'To review', 'Needs tailoring', 'Resumes ready', 'Applied', 'Skipped', ''];
const n = (x: number) => x.toLocaleString('en-US');
const TABS = [{ key: 'days', label: 'Days' }, { key: 'all', label: 'All jobs' }];

/** `/jobs`: Days (default) or All jobs (`?tab=all`, every stored job; the old Job scraper page redirects here). */
export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(params.get('add') === '1'); // the old /resume (Tailor resume) lands here
  const [scraper, setScraper] = useState(false);
  const admin = useAuth().user?.role === 'admin';
  const navigate = useNavigate();
  const tab = params.get('tab') === 'all' ? 'all' : 'days';
  const discard = useDiscardGuard(); // All jobs' open job may have unsaved edits
  return (
    <div className="space-y-4">
      <PageHeader title="Jobs" action={<>
        <Link to="/resume/generated" className="btn btn-outline">Resume history</Link>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>+ Add job</button>
        {admin && <button type="button" className="btn btn-outline" onClick={() => setScraper(true)}>Scraper ⚙</button>}
      </>} />
      {admin && <SidePanel open={scraper} wide title="Scraper" onClose={() => setScraper(false)}>{scraper && <ScraperControls sites={[]} onBrowse={() => setScraper(false)} />}</SidePanel>}
      {adding && // `today` is resolved by the server in the scraper's timezone; the response names the day to open.
      <AddJobDialog open day="today" onClose={() => setAdding(false)} onAdded={(d) => discard.guard(() => navigate(`/jobs/days/${d}`))} />}
      {/* Switching tabs drops the other tab's URL filters. */}
      <Tabs tabs={TABS} value={tab} onChange={(t) => discard.guard(() => setParams(t === 'all' ? { tab: 'all' } : {}))} ariaLabel="Jobs views" navGap="mb-4">
        {tab === 'all' ? <AllJobs discard={discard} /> : <DaysTable />}
      </Tabs>
      {discard.dialog}
    </div>
  );
}

/** One row per scraped day; steps 2-4 are this user's profiles, step 1 and Skipped are the whole team's. */
function DaysTable() {
  const { data, error, isLoading } = useSWR(['jobs-days'], () => listJobDays(30));
  return (
    <>
      {error && !data ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load days: {error instanceof Error ? error.message : String(error)}</p>
      ) : isLoading && !data ? (
        <LoadingSpinner className="p-6" text="Loading..." />
      ) : (
        <div className="table-wrap">
          <table className="min-w-full text-sm">
            <thead className="table-head">
              <tr>{HEADERS.map((h) => <th key={h || 'open'} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr>
            </thead>
            <tbody className="row-divider">
              {!data?.length ? (
                <tr><td colSpan={HEADERS.length} className="p-6 text-sm text-muted">No days yet. Jobs appear here once a scrape runs.</td></tr>
              ) : data.map((d) => {
                const to = `/jobs/days/${d.day}`;
                return (
                  <tr key={d.day}>
                    <td className="px-3 py-2 whitespace-nowrap"><Link className="link font-semibold" to={to}>{dayLabel(d.day)}</Link></td>
                    <td className="px-3 py-2">{n(d.newJobs)}</td>
                    <td className={`px-3 py-2 ${d.toReview > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}`}>{n(d.toReview)}</td>
                    <td className="px-3 py-2">{n(d.mine.ready)}</td>
                    <td className="px-3 py-2">{n(d.mine.tailored)}</td>
                    <td className="px-3 py-2">{n(d.mine.applied)}</td>
                    <td className="px-3 py-2">{n(d.skipped)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Link className={d.toReview > 0 ? 'btn btn-primary' : 'btn'} to={to}>{d.toReview > 0 ? 'Review' : 'Open'}</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
