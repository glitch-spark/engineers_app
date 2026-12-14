import type { ScraperSiteRun } from '../api/endpoints';

export const OTHER = 'Other / low volume';
export const UNAVAILABLE = 'Not available to run';

const GROUPS: [string, string[]][] = [
  ['Large job boards', ['jobright', 'builtin', 'wearedevelopers', 'dice', 'linkedin', 'tealhq', 'levelsfyi', 'hiringcafe', 'simplify',
    'postjobfree', 'careersite', 'omnijobs', 'iitjobs']],
  ['Remote-only boards', ['remoterocketship', 'remotewlb', 'himalayas', 'remoteyeah', 'jobgether', 'remotejobsfinder', 'tryremotely',
    'weworkremotely', 'findmyremote', 'remotejobs', 'remotearmy', 'jobicy', '4dayweek', 'remotive', 'jobspresso', 'workingnomads',
    'rubyonremote', 'realworkfromanywhere', 'wearedistributed', 'hubstafftalent',
    'dailyremote', 'remotefront', 'remotecom', 'remoteco', 'arcdev']],
  ['Company career sites (ATS)', ['workable', 'greenhouse', 'ashby', 'lever', 'smartrecruiters']],
  ['Startup & AI boards', ['startupjobs', 'aijobs', 'jobanni', 'up2staff', 'techjobsforgood']],
];
const GROUP_OF = new Map(GROUPS.flatMap(([g, sites]) => sites.map((s) => [s, g] as const)));

// Display-only merge of misspelled / duplicate site keys; runs still send the scraper's own ids.
const ALIASES: Record<string, string> = {
  remoterokcetship: 'remoterocketship', hringcafe: 'hiringcafe', wwwlevelsfyi: 'levelsfyi', aijobscom: 'aijobs',
  jobgetherintegration: 'jobgether', hiringcafeintegration: 'hiringcafe', wearedistributedorg: 'wearedistributed',
};
const canonical = (site: string) => ALIASES[site] ?? site;

/** One shown site: `ids` are the scraper's runnable ids behind it (empty: it can't be run, so it sits in UNAVAILABLE). */
export type SiteRow = { name: string; ids: string[]; count: number; run: ScraperSiteRun | null };
export type SiteGroup = { name: string; sites: SiteRow[]; count: number };

/** Runnable sites plus sites with jobs, merged by alias, grouped (fixed order, Other, then UNAVAILABLE for sites the
 *  scraper doesn't offer) and sorted by count. */
export function groupSites(runnable: string[], counts: { site: string; seen: number }[], runs: Record<string, ScraperSiteRun>): SiteGroup[] {
  const rows = new Map<string, SiteRow>();
  const row = (site: string) => {
    const name = canonical(site);
    if (!rows.has(name)) rows.set(name, { name, ids: [], count: 0, run: null });
    return rows.get(name)!;
  };
  for (const id of runnable) row(id).ids.push(id);
  for (const c of counts) row(c.site).count += c.seen;
  for (const [site, r] of Object.entries(runs)) {
    const it = row(site);
    if (!it.run || (r.finishedAt ?? '') > (it.run.finishedAt ?? '')) it.run = r;
  }
  rows.delete('manual'); // hand-added jobs, not a scrape site
  const groupOf = (r: SiteRow) => (r.ids.length ? GROUP_OF.get(r.name) ?? OTHER : UNAVAILABLE);
  return [...GROUPS.map(([g]) => g), OTHER, UNAVAILABLE]
    .map((name) => {
      const sites = [...rows.values()].filter((r) => groupOf(r) === name)
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      return { name, sites, count: sites.reduce((n, s) => n + s.count, 0) };
    })
    .filter((g) => g.sites.length);
}
