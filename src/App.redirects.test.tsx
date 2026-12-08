// @vitest-environment jsdom
import { describe, it } from 'vitest';

// Phase 2 (after the parity checklist is ticked): old pages redirect into Jobs. Un-skip with the switch-over.
describe('phase 2 redirects', () => {
  it.skip('/job-applies and /job-applies/:runId -> /jobs/days/{sourceDay or today}', () => {});
  it.skip('/resume -> /jobs/days/{today}?add=1', () => {});
  it.skip('/job-scraper/days/:day -> /jobs/days/:day', () => {});
  it.skip('/resume/generated stays as Resume history (header link on Jobs)', () => {});
  it.skip('/preferences -> Profiles -> Default prompts', () => {});
});
