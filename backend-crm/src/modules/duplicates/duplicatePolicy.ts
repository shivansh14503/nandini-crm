import { AsyncLocalStorage } from 'node:async_hooks';
import { currentRequest } from '../../services/auditContext.js';
import type { DupModule } from './core/rules.js';
import { ACK_HEADER, parseAckHeader } from './duplicateAck.js';
import type { AckEntry } from './duplicate.types.js';

/**
 * Duplicate rules (DAT-01): how the code that is running treats a warn match, set by the channel (import, lead
 * conversion, mass update, seed, intake) with `runWithDuplicatePolicy`. Its own AsyncLocalStorage, apart from the
 * audit context: `runAsRevertOf` rebuilds the audit store on an undo, which would drop a field kept there.
 *
 * A request's acknowledgement tokens come from its `X-Duplicate-Ack` header, read lazily through the audit context's
 * request (kept on undo; an import or job has none, so the header never leaks into one).
 */

export type OnWarn = 'refuse' | 'accept';

export interface DuplicatePolicy {
    /** Unset: inherit; the default is `refuse` (a warn passes only with a valid acknowledgement). */
    onWarn?: OnWarn;
    /** Records never reported (the lead being converted, the organization a conversion just created). */
    exclude?: { module: DupModule; id: string }[];
    /** `changedOnly` (mass update): `always` rules run only for values that changed, like `whenChanged`. */
    updateMode?: 'rules' | 'changedOnly';
    /** Called with each save's acknowledged matches (`reportAcknowledged`); unset: inherit. */
    onAcknowledged?: (acknowledged: readonly AckEntry[]) => void;
}

export type ResolvedPolicy = Required<Omit<DuplicatePolicy, 'onAcknowledged'>> & { tokens: string[] };

const storage = new AsyncLocalStorage<DuplicatePolicy>();

/** Runs `fn` under `policy`, merged with the enclosing one: `onWarn` / `updateMode` / `onAcknowledged` override, `exclude` adds up. */
export function runWithDuplicatePolicy<T>(policy: DuplicatePolicy, fn: () => T): T {
    const parent = storage.getStore() ?? {};
    return storage.run(
        {
            onWarn: policy.onWarn ?? parent.onWarn,
            updateMode: policy.updateMode ?? parent.updateMode,
            exclude: [...(parent.exclude ?? []), ...(policy.exclude ?? [])],
            onAcknowledged: policy.onAcknowledged ?? parent.onAcknowledged,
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
 * Tells the enclosing channel about a save that went ahead with warn matches (`onAcknowledged`, e.g. the import counts
 * its rows created with a warning). Called by `enforceDuplicateRules`; does nothing without a listener.
 */
export function reportAcknowledged(acknowledged: readonly AckEntry[]): void {
    if (acknowledged.length > 0) storage.getStore()?.onAcknowledged?.(acknowledged);
}
