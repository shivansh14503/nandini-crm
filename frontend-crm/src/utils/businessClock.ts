import { getBusinessTimeZone } from './formats';
import { instantToZonedWallClock } from './zonedTime';

/**
 * The business clock for code that isn't a component: validation, default values, exports, a click. Named as the API's own
 * (backend-crm/src/validators/notInPast.ts), whose rules it has to agree with: the server's time in the business timezone,
 * whatever the clock and zone of this device.
 *
 * Never call it in a render or a memo: the React Compiler keeps the first answer for as long as the page is open. What a
 * component draws reads `useNow` / `useBusinessNow` (hooks/useNow.ts) and `useBusinessToday` (utils/userAvailability.ts).
 */

/** How far the server's clock is ahead of this device's, in ms (0 until the server told its time). */
let ahead = 0;

/** Takes the time the server just answered with (`now` of GET /api/activities/meta). */
export function setServerTime(now: string | undefined): void {
    const time = now ? Date.parse(now) : NaN;
    if (Number.isFinite(time)) ahead = time - Date.now();
}

/** The server's time as an instant (ms). */
export const serverNow = (): number => Date.now() + ahead;

/** Now as a business wall clock, `YYYY-MM-DDTHH:mm` (the `datetime-local` format). */
export const businessNow = (): string => instantToZonedWallClock(new Date(serverNow()), getBusinessTimeZone());

/** Today on the business calendar, `YYYY-MM-DD` (the `date` input format). */
export const businessToday = (): string => businessNow().slice(0, 10);
