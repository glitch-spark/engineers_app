import * as api from '../../api/endpoints';
import BadListFilter, { type BadItem, type BadListKind } from './BadListFilter';

const items = (r: { sites: api.BadSite[] }): BadItem[] => r.sites.map((s) => ({ name: s.site, on: s.on }));

const SITES: BadListKind = {
  key: 'job-scraper-bad-sites',
  load: () => api.getBadSites().then(items),
  set: (site, on) => api.setBadSite(site, on).then(items),
  remove: (site) => api.removeBadSite(site).then(items),
  label: 'Bad sites',
  intro: 'Jobs whose link is on a ticked site are hidden for the whole team.',
  noun: 'site',
  nouns: 'sites',
  ask: 'Enter a site like dice.com',
  placeholder: 'dice.com or a job link',
  inputMode: 'url',
};

/** To review's "Bad sites" filter: the team's shared list of job sites whose links are hidden (see BadListFilter). */
export default function BadSitesFilter(props: { counts?: Record<string, number>; onChanged: () => void; locked?: string }) {
  return <BadListFilter kind={SITES} {...props} />;
}
