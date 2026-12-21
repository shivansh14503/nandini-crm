import type { prisma, TransactionClient } from '../../config/prisma.js';
import { labelFromChanges, type AuditEntityType } from '../../services/auditCatalog.js';
import { parseCustomFields } from '../../utils/mappers.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { conditionFieldsFor, conditionRecord, recordValue } from '../conditions/conditionFields.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { evaluateConditions, type ConditionGroup, type RuleResult } from '../conditions/core/conditions.js';
import type { FormModuleKey } from '../form-configs/virtualForms.js';
import { builtInRule, parseBuiltInSettings, type BuiltInRuleInfo, type BuiltInRuleKey, type BuiltInSettings } from './workflow.builtIn.js';
import { WORKFLOW_ENGINE } from './workflow.constants.js';
import type { WorkflowRunDetail } from './workflow.core.js';

/**
 * Built-in rules inside a save (CRM-642). A module's save asks `inSaveRule` whether a built-in rule applies to the
 * record it is saving: the rule must be on (Admin › Workflows) and the record must meet the conditions an admin added.
 * The save then runs the rule's step itself, with the rule's settings, and logs the run (`InSaveRun.log`), all in its
 * own transaction. A rule nobody has opened yet has no stored row: it is on, with the built-in settings. The built-in
 * notification rules (CRM-643) are asked the same way by the code that sends them, outside a transaction.
 *
 * Imports no module service, so every service can call it.
 */

export interface InSaveRun {
    info: BuiltInRuleInfo;
    /** The admin's settings; a key left out means the built-in value. */
    settings: BuiltInSettings;
    /** Writes the run log row (F-05 RuleRun) of what the step did, or why it failed (`failed`). */
    log(db: Db, record: { id: string }, message: string, user: Pick<AuthUser, 'username'>, outcome?: 'done' | 'failed'): Promise<void>;
}

export interface InSaveInput {
    /** The record as its conditions read it (the DTO being saved); read only when the rule has conditions. */
    record: () => Record<string, unknown> | Promise<Record<string, unknown>>;
    /** The record before the update, for "changed" tests. */
    previous?: Record<string, unknown>;
}

const EMPTY: ConditionGroup = { match: 'all', conditions: [] };

function conditionsOf(json: string | null | undefined): ConditionGroup {
    if (!json) return EMPTY;
    try {
        const parsed = JSON.parse(json) as ConditionGroup;
        return parsed && Array.isArray(parsed.conditions) ? parsed : EMPTY;
    } catch {
        return EMPTY;
    }
}

type Db = TransactionClient | typeof prisma;

/** A built-in rule as it is set now: `applies` tests it on a record (several records can share one read of the rule). */
export interface LoadedBuiltInRule {
    info: BuiltInRuleInfo;
    settings: BuiltInSettings;
    /** The rule's run on this record, or null when its conditions don't hold. */
    applies(input: InSaveInput): Promise<InSaveRun | null>;
}

/** The built-in rule as it is set now, or null when it is off. */
export async function loadBuiltInRule(db: Db, key: BuiltInRuleKey): Promise<LoadedBuiltInRule | null> {
    const info = builtInRule(key);
    const row = await db.workflowRule.findUnique({ where: { id: info.id }, select: { name: true, isActive: true, conditionsJson: true, settingsJson: true } });
    if (row && !row.isActive) return null;
    const conditions = conditionsOf(row?.conditionsJson);
    const settings = parseBuiltInSettings(info, row?.settingsJson);
    const ruleName = row?.name ?? info.name;
    return {
        info,
        settings,
        async applies(input) {
            let results: RuleResult[] = [];
            if (conditions.conditions.length > 0) {
                const now = new Date();
                const record = await input.record();
                const creator = typeof record.createdBy === 'string' ? record.createdBy : '';
                const fields = await conditionFieldsFor(info.module as FormModuleKey);
                const previous = input.previous ? conditionRecord(input.previous, creator, now) : undefined;
                const evaluation = evaluateConditions(conditions, conditionRecord(record, creator, now), fields, businessConditionContext(recordValue, previous));
                if (!evaluation.matched) return null;
                results = evaluation.rules;
            }
            return {
                info,
                settings,
                async log(logDb, record, message, user, outcome = 'done') {
                    const code = (record as Record<string, unknown>)[info.codeKey ?? ''];
                    const detail: WorkflowRunDetail = {
                        trigger: 'save',
                        record: [typeof code === 'string' ? code : undefined, labelFromChanges(info.entityType, record.id, record)].filter(Boolean).join(' · ') || record.id,
                        depth: 1,
                        conditions: results,
                        actions: [{ type: 'builtIn', status: outcome, message }],
                        branch: 'then',
                    };
                    await logDb.ruleRun.create({
                        data: {
                            engine: WORKFLOW_ENGINE,
                            module: info.module,
                            entityType: info.entityType,
                            entityId: record.id,
                            ruleId: info.id,
                            ruleName: ruleName.slice(0, 120),
                            outcome,
                            result: message.slice(0, 200),
                            detailJson: JSON.stringify(detail),
                            trigger: currentAuditOrigin()?.source ?? null,
                            actor: user.username.slice(0, 50),
                        },
                    });
                },
            };
        },
    };
}

/** The built-in rule's run on this record, or null when the rule is off or its conditions don't hold. */
export async function inSaveRule(db: Db, key: BuiltInRuleKey, input: InSaveInput): Promise<InSaveRun | null> {
    return (await loadBuiltInRule(db, key))?.applies(input) ?? null;
}

const asStoredValue = (value: unknown): unknown => {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'bigint') return Number(value);
    // Prisma decimals.
    if (value && typeof value === 'object' && typeof (value as { toNumber?: unknown }).toNumber === 'function') return (value as { toNumber: () => number }).toNumber();
    return value;
};

/**
 * A record as stored: its table row with the custom fields opened up, for code that has no DTO at hand (a rule on a
 * record in the recycle bin, the built-in rules of a sweep). Null when the row is gone.
 */
export async function storedRecord(db: Db, entityType: AuditEntityType, id: string): Promise<Record<string, unknown> | null> {
    const delegate = (db as unknown as Record<string, { findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null> }>)[
        `${entityType[0].toLowerCase()}${entityType.slice(1)}`
    ];
    const row = await delegate.findUnique({ where: { id } });
    if (!row) return null;
    const { customDataJson, ...fields } = row;
    const record: Record<string, unknown> = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, asStoredValue(v)]));
    record.customFields = parseCustomFields(typeof customDataJson === 'string' ? customDataJson : null);
    return record;
}
