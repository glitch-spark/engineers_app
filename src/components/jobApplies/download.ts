import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';

/** Same download as the Resume page: <Profile>/<Company>/Resume.pdf into a picked folder, else one zip. Toasts the outcome. */
export async function saveResumes(runId: string, body: api.JobApplyDownloadRequest): Promise<void> {
  return saveResumesAcross([{ runId, body }]);
}

/** The same for jobs of several runs (the Jobs page's All days scope), with one toast. */
export async function saveResumesAcross(parts: { runId: string; body: api.JobApplyDownloadRequest }[]): Promise<void> {
  try {
    const { downloaded, skipped } = await api.downloadJobApplyResumesAcross(parts);
    const left = skipped ? ` · ${skipped} skipped: need tailoring` : '';
    if (downloaded) notify.success(`Downloaded ${downloaded} resume${downloaded === 1 ? '' : 's'}${left}`);
    else notify.info(`No resume to download${left}`);
  } catch (err) {
    notify.error(err, 'Could not download the resumes');
  }
}
