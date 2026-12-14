import { expect, it } from 'vitest';
import { groupSites } from './scraperSiteGroups';

it('puts the newly enabled boards under Remote-only boards, not Other', () => {
  const boards = ['arcdev', 'dailyremote', 'remotecom', 'remotefront', 'remotive', 'workingnomads'];
  const groups = groupSites(boards, [], {});
  expect(groups.map((g) => [g.name, g.sites.map((s) => s.name)])).toEqual([['Remote-only boards', boards]]);
});
