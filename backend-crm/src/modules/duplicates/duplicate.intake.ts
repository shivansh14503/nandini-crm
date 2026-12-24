import type { TransactionClient } from '../../config/prisma.js';
import { cacheService, type CachedEntity } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import type { EmailOwner } from '../shared/entityEmails.js';
import { runInTransaction } from '../shared/transactions.js';
import type { DupModule } from './core/rules.js';
import { isDuplicateError } from './duplicate.errors.js';
import type { DuplicateMatchDto } from './duplicate.types.js';
import { runWithDuplicatePolicy } from './duplicatePolicy.js';

/**
 * Duplicate rules (DAT-01): the one entry point for channels that create records without a person at a form:
 * IndiaMART (INT-01, modules/integrations/indiamart.intake.ts), web-to-lead (SAL-05) and the public API (INT-03). The
 * channel decides what a match does instead of asking: on a warn match `link` to the existing record, `create` anyway
 * (audited), `linkElseCreate` (link to an exact match, else create anyway) or `skip`; on a block `link`, `skip` or
 * `fail`. A link goes only to an exact match the channel's user may open and that isn't deleted. It needs an
 * `AuthUser` (the channel's service user): visibility and the default Assigned To depend on it.
 */

export type IntakeSource = 'indiamart' | 'webForm' | 'api';

export interface IntakeArgs {
    module: DupModule;
    source: IntakeSource;
    user: AuthUser;
    onWarn: 'link' | 'create' | 'linkElseCreate' | 'skip';
    onBlock: 'link' | 'skip' | 'fail';
    /** Creates the record in the transaction, e.g. `tx => createLeadRecord(tx, input, user, rating, lookups)`. Leads also return their follow-up rows. */
    create: (tx: TransactionClient) => Promise<{ id: string; followUpRows?: ActivityCommitRow[] }>;
}

export interface IntakeResult {
    outcome: 'created' | 'linked' | 'skipped';
    /** The record created or linked (a lead intake may link a contact or an organization). */
    record: { module: DupModule; id: string } | null;
    matches: DuplicateMatchDto[];
}

/** What the module's own `create` does after its commit: caches, email checks, follow-up work. */
async function afterCreate(module: DupModule, id: string, user: AuthUser, followUpRows: ActivityCommitRow[] = []): Promise<void> {
    // Intake makes leads, contacts and organizations only.
    await cacheService.invalidateEntityCaches(module as CachedEntity);
    const emailOwner: Partial<Record<DupModule, EmailOwner>> = {
        leads: { leadId: id },
        contacts: { contactId: id },
        organizations: { organizationId: id },
        referrals: { referralId: id },
    };
    const owner = emailOwner[module];
    if (owner) {
        const { queueEmailVerification } = await import('../email-verification/emailVerification.service.js');
        queueEmailVerification(owner);
    }
    if (module === 'leads' && followUpRows.length > 0) {
        const { afterFollowUpCommit } = await import('../activities/activity.followUp.js');
        await afterFollowUpCommit(followUpRows, user);
    }
}

export interface IntakeDeps {
    transaction: <T>(fn: (tx: TransactionClient) => Promise<T>) => Promise<T>;
    afterCreate: (module: DupModule, id: string, user: AuthUser, followUpRows?: ActivityCommitRow[]) => Promise<void>;
}

const defaultDeps: IntakeDeps = { transaction: runInTransaction, afterCreate };

export async function intakeRecord(args: IntakeArgs, deps: IntakeDeps = defaultDeps): Promise<IntakeResult> {
    try {
        const created = await deps.transaction((tx) => runWithDuplicatePolicy({ onWarn: args.onWarn === 'create' ? 'accept' : 'refuse' }, () => args.create(tx)));
        await deps.afterCreate(args.module, created.id, args.user, created.followUpRows);
        return { outcome: 'created', record: { module: args.module, id: created.id }, matches: [] };
    } catch (err) {
        if (!isDuplicateError(err)) throw err;
        const matches = err.duplicates?.matches ?? [];
        const blocked = err.code === 'DUPLICATE_RECORD';
        const choice = blocked ? args.onBlock : args.onWarn;
        if (choice === 'fail') throw err;
        if (choice === 'link' || choice === 'linkElseCreate') {
            const exact = matches.find((m) => m.visible && m.matchKind === 'exact' && m.id);
            // Rule matches only name records of modules with duplicate rules, never an opportunity's document.
            if (exact?.id && exact.module !== 'documents') return { outcome: 'linked', record: { module: exact.module, id: exact.id }, matches };
        }
        // Warn matches only, none to link to: saved anyway (the acknowledged matches are audited with the record).
        if (choice === 'linkElseCreate') return { ...(await intakeRecord({ ...args, onWarn: 'create' }, deps)), matches };
        return { outcome: 'skipped', record: null, matches };
    }
}
