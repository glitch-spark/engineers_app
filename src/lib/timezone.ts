import { zonedDateKey } from './interviewTimezone';

// Was process.env.APP_TIMEZONE in the Next build; rewritten for browser via Vite's import.meta.env.
const tz = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env)?.VITE_APP_TIMEZONE;
/** The team's zone. The default is the backend's own (`APP_TIMEZONE`). */
export const APP_TZ = tz || 'America/New_York';

/** Today as the server counts it (`YYYY-MM-DD`), whatever the browser's zone: it refuses to save a later day. */
export const appToday = (): string => zonedDateKey(new Date(), APP_TZ);
