/** The day's run is still reading or scoring jobs: the page polls (ms) until it settles. */
export const scoringPoll = (runStatus?: string | null) => (runStatus === 'queued' || runStatus === 'running' ? 4000 : 0);
