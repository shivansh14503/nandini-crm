import type { LocationSignal } from '@/types/pulseLocation.types';

/** When a person is asked for their location, and when their browser is (CRM-739, CRM-751). Pure; unit tested in backend-crm/src/validators/locationAsking.test.ts. */

/**
 * Whether the message about it is shown: until they answer it, once per browser. Never where the browser was told no or
 * can't give a location. `allowed`: they just allowed it in the browser's own settings; who said "Not now" before reads
 * the message then, as nothing is recorded until they went on from it.
 */
export const mayAsk = ({ signal, noticed, asked, allowed }: { signal: LocationSignal; noticed: boolean; asked: boolean; allowed: boolean }): boolean =>
    signal === 'granted' ? !noticed && (!asked || allowed) : signal === 'prompt' && !asked;

/** A device that gave no place isn't tried again before. */
const FAILED_WAIT_MS = 5 * 60_000;

/**
 * Whether the browser is asked for the place the server wants. Only while it says that it is allowed: otherwise it would
 * put its own question to the person, again and again.
 */
export const mayRead = ({ state, failedAt, now }: { state: PermissionState; failedAt: number | null; now: number }): boolean => state === 'granted' && (failedAt === null || now - failedAt >= FAILED_WAIT_MS);
