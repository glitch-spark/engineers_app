import { useState } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { ResumeJob } from '../../api/endpoints';
import Modal from '../Modal';
import Pagination from '../Pagination';
import ApplicationQuestions from '../interview/ApplicationQuestions';
import { notify } from '../../lib/notify';

const created = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—');

/**
 * The Jobs page's ⋯ More → "Older resumes": resumes made before the Jobs page (old Auto apply runs, Tailor resume),
 * i.e. not tied to a Jobs-page run. PDF download, and a job's cover letter / application questions (nothing is
 * generated until a button is pressed). The full list stays at /resume/generated.
 */
export default function OlderResumesDialog({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, error, mutate } = useSWR(['older-resumes', page], () => api.listResumeJobs({ older: true, page, limit: 20 }));
  const jobs = data?.jobs ?? [];
  const open = jobs.find((j) => j._id === openId);

  const download = (j: ResumeJob) => api.downloadResumeJob(j).catch((e) => notify.error(e, 'Could not download the resume'));

  return (
    <Modal open size="lg" title={open ? `Older resumes · ${open.companyName}` : 'Older resumes'} onClose={onClose}>
      {open ? (
        <div className="space-y-3 text-sm">
          <button type="button" className="link text-[13px]" onClick={() => setOpenId(null)}>← Back to the list</button>
          <p className="text-[13px] text-muted">{open.profileName} · {created(open.createdAt)}</p>
          <ApplicationQuestions job={open} onChanged={() => void mutate()} />
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-muted">
            Resumes made before the Jobs page (old Auto apply runs and Tailor resume). Download, plus the same cover letter and
            application questions. <Link className="link" to="/resume/generated">Open the full list ↗</Link>
          </p>
          {error && <p role="alert" className="text-red-700 dark:text-red-400">Couldn't load resumes: {error instanceof Error ? error.message : String(error)}</p>}
          {data && !jobs.length && <p className="text-muted">No older resumes.</p>}
          {jobs.length > 0 && (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs font-semibold text-muted dark:border-zinc-700">
                  <th className="py-2 pr-2">Company</th><th className="px-2 py-2">Profile</th><th className="px-2 py-2">Created</th><th className="py-2 pl-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {jobs.map((j) => (
                  <tr key={j._id}>
                    <td className="py-2 pr-2">
                      <button type="button" className="text-left font-semibold text-strong hover:underline" onClick={() => setOpenId(j._id)}>{j.companyName}</button>
                    </td>
                    <td className="px-2 py-2 text-body">{j.profileName}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-muted">{created(j.createdAt)}</td>
                    <td className="whitespace-nowrap py-2 pl-2 text-right">
                      {j.status === 'completed'
                        ? <button type="button" className="btn-outline btn-sm" aria-label={`PDF of ${j.companyName}`} onClick={() => void download(j)}>PDF ↓</button>
                        : <span className="text-xs text-muted">{j.status}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pagination label="Older resumes pages" info={data?.pagination} onPage={setPage} />
        </div>
      )}
    </Modal>
  );
}
