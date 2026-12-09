import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { leadService } from '../leads/lead.service.js';
import type { AssignmentDecision } from './autoAssign.core.js';
import { conditionFieldsFor } from '../conditions/conditionFields.js';
import { ENTITY_TYPES, runAutoAssignment } from './autoAssign.engine.js';
import { autoAssignModuleSchema, createAssignmentRulesService, ruleDraftSchema } from './autoAssign.rules.js';
import { loadAutoAssignment, type AutoAssignModule } from './autoAssign.setting.js';
import { ruleRunsService, type RuleRunDto } from './ruleRuns.service.js';

/** The Admin › Automation › Auto-assignment services (AUT-02 + F-05). */

export const assignmentRulesService = createAssignmentRulesService({ fields: conditionFieldsFor });

export const testBodySchema = z.object({
    module: autoAssignModuleSchema,
    /** The record's id or number (`LD-1004`). */
    record: z.string().trim().min(1).max(100),
    /** A rule being edited: tested alone, without the fallback owner. Absent: every saved rule, as a create would run. */
    rule: ruleDraftSchema.optional(),
});

export interface AssignmentTestResult {
    record: { id: string; code: string | null; name: string | null; assignedTo: string | null };
    decision: AssignmentDecision;
    /** Whether auto-assignment is on for the module (a test works either way). */
    enabled: boolean;
}

/** The record a test runs on, as its module's API returns it, by id or number; 404 when there's none. */
async function testRecord(module: AutoAssignModule, ref: string): Promise<Record<string, unknown> & { id: string }> {
    if (module === 'leads') {
        const row = await prisma.lead.findFirst({ where: { isDeleted: false, OR: [{ id: ref }, { leadCode: ref }] }, select: { id: true } });
        if (!row) throw HttpError.notFound(`No lead "${ref}". Enter a lead's number or open the lead and copy it.`);
        // Admins with the Automation area test any lead (rules run for everyone's leads).
        return (await leadService.listByIds([row.id]))[0] as unknown as Record<string, unknown> & { id: string };
    }
    throw HttpError.notFound('Unknown module');
}

export const autoAssignService = {
    /** "Test on a record": what the rules (or one draft rule) would do with a saved record. Nothing is written. */
    async test(body: z.infer<typeof testBodySchema>, user: AuthUser): Promise<AssignmentTestResult> {
        const record = await testRecord(body.module, body.record);
        const rules = body.rule ? [await assignmentRulesService.draft(body.rule, body.module)] : undefined;
        const decision = await runAutoAssignment(prisma, { module: body.module, record, actor: user, dryRun: true, rules, noFallback: Boolean(body.rule) });
        const settings = await loadAutoAssignment();
        return {
            record: {
                id: record.id,
                code: typeof record.leadCode === 'string' ? record.leadCode : null,
                name: typeof record.name === 'string' ? record.name : null,
                assignedTo: typeof record.assignedTo === 'string' ? record.assignedTo : null,
            },
            decision,
            enabled: settings[body.module].enabled,
        };
    },

    /** Which modules have auto-assignment on (for the forms: Assigned To may be left blank). */
    async status(): Promise<Record<AutoAssignModule, { enabled: boolean }>> {
        const settings = await loadAutoAssignment();
        return { leads: { enabled: settings.leads.enabled } };
    },

    /** "Why was this assigned?": the record's latest assignment run, for anyone who may view the record. */
    async why(module: AutoAssignModule, id: string, user: AuthUser): Promise<RuleRunDto | null> {
        if (module === 'leads') await leadService.getById(id, user);
        return ruleRunsService.latestFor(ENTITY_TYPES[module], id);
    },
};
