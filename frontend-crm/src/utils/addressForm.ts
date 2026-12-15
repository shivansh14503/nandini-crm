import { normalizeLegacyStateName } from '@/data/addressMaster';
import { normalizeCountryValue } from './address';

// Form-only address helpers: they load the state lists of the address master, so they live apart from ./address,
// which lists and drawers import to print an address (code review P6).

/**
 * Returns a copy of `record` with each [countryField, stateField] pair normalised: country to ISO2
 * (see normalizeCountryValue) and state to the master's canonical name ('orissa' → 'Odisha'; manual entries kept).
 * Use when loading saved records into forms so legacy data prefills the address master fields.
 */
export function normalizeAddressFields<T extends object>(
    record: T,
    pairs: ReadonlyArray<readonly [country: keyof T, state: keyof T]>
): T {
    const next: Record<keyof T, unknown> = { ...record };
    for (const [countryKey, stateKey] of pairs) {
        const country = normalizeCountryValue(next[countryKey] as string | undefined);
        next[countryKey] = country;
        next[stateKey] = normalizeLegacyStateName(next[stateKey] as string | undefined, country);
    }
    return next as T;
}
