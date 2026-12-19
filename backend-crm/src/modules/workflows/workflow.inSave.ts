import type { TransactionClient } from '../../config/prisma.js';
import { labelFromChanges } from '../../services/auditCatalog.js';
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
 * own transaction. A rule nobody has opened yet has no stored row: it is on, with the built-in settings.
 *
 * Imports no module service, so every service can call it.
 */

export interface InSaveRun {
    info: BuiltInRuleInfo;
    /** The admin's settings; a key left out means the built-in value. */
    settings: BuiltInSettings;
    /** Writes the run log row (F-05 RuleRun) of what the step did. */
    log(tx: TransactionClient, record: { id: string }, message: string, user: AuthUser): Promise<void>;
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

/** The built-in rule's run on this record, or null when the rule is off or its conditions don't hold. */
export async function inSaveRule(tx: TransactionClient, key: BuiltInRuleKey, input: InSaveInput): Promise<InSaveRun | null> {
    const info = builtInRule(key);
    const row = await tx.workflowRule.findUnique({ where: { id: info.id }, select: { name: true, isActive: true, conditionsJson: true, settingsJson: true } });
    if (row && !row.isActive) return null;
    const conditions = conditionsOf(row?.conditionsJson);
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
    const ruleName = row?.name ?? info.name;
    return {
        info,
        settings: parseBuiltInSettings(info, row?.settingsJson),
        async log(db, record, message, user) {
            const code = (record as Record<string, unknown>)[info.codeKey];
            const detail: WorkflowRunDetail = {
                trigger: 'save',
                record: [typeof code === 'string' ? code : undefined, labelFromChanges(info.entityType, record.id, record)].filter(Boolean).join(' · ') || record.id,
                depth: 1,
                conditions: results,
                actions: [{ type: 'builtIn', status: 'done', message }],
                branch: 'then',
            };
            await db.ruleRun.create({
                data: {
                    engine: WORKFLOW_ENGINE,
                    module: info.module,
                    entityType: info.entityType,
                    entityId: record.id,
                    ruleId: info.id,
                    ruleName: ruleName.slice(0, 120),
                    outcome: 'done',
                    result: message.slice(0, 200),
                    detailJson: JSON.stringify(detail),
                    trigger: currentAuditOrigin()?.source ?? null,
                    actor: user.username.slice(0, 50),
                },
            });
        },
    };
}
