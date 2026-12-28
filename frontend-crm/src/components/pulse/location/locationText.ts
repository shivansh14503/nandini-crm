import type { LocationPlace, LocationRow, LocationScreen } from '@/types/pulseLocation.types';
import { PING_ANSWER_MS } from '@/hooks/queries/usePulse';
import { momentText } from '../kit/time';

/** What the Location tab says about a person and a place. */

/** `within 40 m`, `within 2.3 km`. */
export const accuracyText = (metres: number): string => `within ${metres < 1000 ? `${Math.max(1, metres)} m` : `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)} km`}`;

export const placeText = ({ at, accuracy }: LocationPlace, today: string): string => `${momentText(at, today)}, ${accuracyText(accuracy)}`;

/** Where a place is on Google Maps, which opens in a new tab. */
export const mapsHref = ({ latitude, longitude }: Pick<LocationPlace, 'latitude' | 'longitude'>): string => `https://www.google.com/maps/search/?api=1&query=${latitude}%2C${longitude}`;

type Screen = Pick<LocationScreen, 'asOf' | 'everyMinutes'>;

/** The place is as new as places get: a ping or the automatic update brought it a moment ago. */
export const isFresh = ({ place, open }: LocationRow, { asOf, everyMinutes }: Screen): boolean => open && place !== null && Date.parse(asOf) - Date.parse(place.at) <= (everyMinutes + 2) * 60_000;

/** Their CRM is in front and was asked a moment ago. */
export const isAsking = ({ pingedAt, inFront, signal }: LocationRow, { asOf }: Pick<LocationScreen, 'asOf'>): boolean => pingedAt !== null && inFront && signal === 'granted' && Date.parse(asOf) - Date.parse(pingedAt) < PING_ANSWER_MS;

/** Why there is no newer place, or how it stands. */
export function statusText(row: LocationRow, screen: Pick<LocationScreen, 'asOf'>): string {
    const { signal, noticed, open, inFront, pingedAt } = row;
    if (signal === null) return 'CRM not opened yet';
    if (signal === 'denied') return 'Said no in the browser';
    if (signal === 'insecure') return 'Opened the CRM without HTTPS: no location';
    if (!noticed) return 'Hasn’t answered yet';
    if (signal === 'prompt') return 'Not allowed for every visit in the browser';
    if (signal === 'unavailable') return 'Their device gives no location';
    if (isAsking(row, screen)) return 'Asking…';
    if (!open) return pingedAt ? 'CRM closed. Asked, last known place' : 'CRM closed';
    if (!inFront) return pingedAt ? 'CRM in the background. Answers when they return to it' : 'CRM in the background';
    return pingedAt ? 'No answer yet' : 'CRM open';
}

/** Whether a ping could bring anything: a closed CRM answers if it is opened again soon. */
export const canAnswer = ({ signal, noticed }: LocationRow): boolean => noticed && (signal === 'granted' || signal === 'unavailable');
