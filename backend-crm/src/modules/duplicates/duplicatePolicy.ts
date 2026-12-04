import { AsyncLocalStorage } from 'node:async_hooks';
import { currentRequest } from '../../services/auditContext.js';
import type { DupModule } from './core/rules.js';
import { ACK_HEADER, parseAckHeader } from './duplicateAck.js';
import type { MatchKind } from './match/normalise.js';

/**
 * Duplicate rules (DAT-01): how the code that is running treats a warn match, set by the channel (import, lead
 * conversion, mass update, seed, intake) with `runWithDuplicatePolicy`. Its own AsyncLocalStorage, apart from the
 * audit context: `runAsRevertOf` rebuilds the audit store on an undo, which would drop a field kept there.
 *
 * A request's acknowledgement tokens come from its `X-Duplicate-Ack` header, read lazily through the audit context's
 * request (kept on undo; an import or job has none, so the header never leaks into one).
 */

export type OnWarn = 'refuse' | 'accept' | 'legacyImport';

export interface DuplicatePolicy {
    /** Unset: inherit; the default is `refuse` (a warn passes only with a valid acknowledgement). */
    onWarn?: OnWarn;
    /** Records never reported (the lead being converted, the organization a conversion just created). */
    exclude?: { module: DupModule; id: string }[];
    /** `changedOnly` (mass update): `always` rules run only for values that changed, like `whenChanged`. */
    updateMode?: 'rules' | 'changedOnly';
}

export type ResolvedPolicy = Required<DuplicatePolicy> & { tokens: string[] };

const storage = new AsyncLocalStorage<DuplicatePolicy>();

/** Runs `fn` under `policy`, merged with the enclosing one: `onWarn` / `updateMode` override, `exclude` adds up. */
export function runWithDuplicatePolicy<T>(policy: DuplicatePolicy, fn: () => T): T {
    const parent = storage.getStore() ?? {};
    return storage.run(
        {
            onWarn: policy.onWarn ?? parent.onWarn,
            updateMode: policy.updateMode ?? parent.updateMode,
            exclude: [...(parent.exclude ?? []), ...(policy.exclude ?? [])],
        },
        fn,
    );
}

/** The policy in force, with the current request's acknowledgement tokens (none outside a request). */
export function currentDuplicatePolicy(): ResolvedPolicy {
    const store = storage.getStore() ?? {};
    return {
        onWarn: store.onWarn ?? 'refuse',
        updateMode: store.updateMode ?? 'rules',
        exclude: [...(store.exclude ?? [])],
        tokens: parseAckHeader(currentRequest()?.headers[ACK_HEADER]),
    };
}

/**
 * PR A import (`legacyImport`): the warn matches that still fail a row, exactly today's checks (and what the bulk
 * writers check): an exact stored match of a contact's / referral's mobile, a lead's GSTIN among open leads, an
 * organization's or partner company's GSTIN / PAN. Every other warn match passes, unaudited. Removed in PR B.
 */
export interface LegacyRefusal {
    ruleId: string;
    targetModule: DupModule;
    matchKinds: MatchKind[];
    /** The stored columns that count (today's checks read only these); all of the target's fields when unset. */
    matchedFields?: string[];
}

export const LEGACY_IMPORT_REFUSALS: readonly LegacyRefusal[] = [
    { ruleId: 'contacts.mobile', targetModule: 'contacts', matchKinds: ['exact'], matchedFields: ['mobile'] },
    { ruleId: 'referrals.mobile', targetModule: 'referrals', matchKinds: ['exact'], matchedFields: ['mobile'] },
    { ruleId: 'leads.gstin', targetModule: 'leads', matchKinds: ['exact'] },
    { ruleId: 'organizations.gstin', targetModule: 'organizations', matchKinds: ['exact'] },
    { ruleId: 'organizations.pan', targetModule: 'organizations', matchKinds: ['exact'] },
    { ruleId: 'partnerCompanies.gstin', targetModule: 'partnerCompanies', matchKinds: ['exact'] },
    { ruleId: 'partnerCompanies.pan', targetModule: 'partnerCompanies', matchKinds: ['exact'] },
];

/** Whether a warn match fails an import row under `legacyImport`. */
export function isLegacyImportRefusal(hit: { rule: { id: string }; target: { module: DupModule; matchedField: string }; matchKind: MatchKind }): boolean {
    return LEGACY_IMPORT_REFUSALS.some(
        (r) =>
            r.ruleId === hit.rule.id &&
            r.targetModule === hit.target.module &&
            r.matchKinds.includes(hit.matchKind) &&
            (!r.matchedFields || r.matchedFields.includes(hit.target.matchedField)),
    );
}
