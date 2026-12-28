import type { LocationSignal } from '@/types/pulseLocation.types';

/** When a person is asked for their location, and when their browser is (CRM-739). Pure; unit tested in backend-crm/src/validators/locationAsking.test.ts. */

/**
 * Whether the message about it is shown: once per sign-in at most. Never where the browser was told no or can't give a
 * location, and not once they went on from it and the browser allows it for good.
 */
export const mayAsk = ({ signal, noticed, asked }: { signal: LocationSignal; noticed: boolean; asked: boolean }): boolean => !asked && (signal === 'prompt' || (signal === 'granted' && !noticed));

/** A device that gave no place isn't tried again before. */
const FAILED_WAIT_MS = 5 * 60_000;

/**
 * Whether the browser is asked for the place the server wants. Only while it says that it is allowed: otherwise it would
 * put its own question to the person, again and again.
 */
export const mayRead = ({ state, failedAt, now }: { state: PermissionState; failedAt: number | null; now: number }): boolean => state === 'granted' && (failedAt === null || now - failedAt >= FAILED_WAIT_MS);
