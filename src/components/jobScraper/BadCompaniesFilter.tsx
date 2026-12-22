import * as api from '../../api/endpoints';
import BadListFilter, { type BadItem, type BadListKind } from './BadListFilter';

const items = (r: { companies: api.BadCompany[] }): BadItem[] => r.companies;

const COMPANIES: BadListKind = {
  key: 'job-scraper-bad-companies',
  load: () => api.getBadCompanies().then(items),
  set: (name, on) => api.setBadCompany(name, on).then(items),
  remove: (name) => api.removeBadCompany(name).then(items),
  label: 'Bad companies',
  intro: 'Jobs whose company holds a ticked name as whole words (any case, so “Indeed” hides “Indeed, Inc.”) are hidden for the whole team.',
  noun: 'company',
  nouns: 'companies',
  ask: 'Enter a company name',
  placeholder: 'Indeed',
  inputMode: 'text',
};

/** To review's "Bad companies" filter: the team's shared list of company names whose jobs are hidden (see BadListFilter). */
export default function BadCompaniesFilter(props: { counts?: Record<string, number>; onChanged: () => void; locked?: string }) {
  return <BadListFilter kind={COMPANIES} {...props} />;
}
