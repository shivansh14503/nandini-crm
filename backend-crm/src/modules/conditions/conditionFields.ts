import { prisma } from '../../config/prisma.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { formFieldsOf, type FormModuleKey } from '../form-configs/virtualForms.js';
import { conditionFieldsFromForm, type ConditionField } from './core/conditions.js';

/**
 * The record side of rule conditions (F-02), shared by the rule engines (AUT-02 auto-assignment, AUT-01 workflows):
 * the fields a module's rules can test, and a record as the conditions read it.
 */

/**
 * Fields a module's rules can test (Form Builder fields, or a virtual module's fixed list; record fields; active users
 * as options of user fields).
 */
export async function conditionFieldsFor(module: FormModuleKey): Promise<ConditionField[]> {
    const [configs, users] = await Promise.all([
        formConfigService.getAllConfigs(true),
        prisma.user.findMany({ where: { isActive: true }, select: { username: true, fullName: true }, orderBy: { fullName: 'asc' } }),
    ]);
    return conditionFieldsFromForm(
        formFieldsOf(configs, module),
        configs.categories.map((c) => ({ key: c.key, options: c.options })),
        users.map((u) => ({ value: u.username, label: u.fullName.trim() || u.username })),
    );
}

const DAY_MS = 86_400_000;

/** A record (create input or saved row) with the record fields every module has, for the conditions. Pure. */
export function conditionRecord(record: Record<string, unknown>, creator: string, now: Date): Record<string, unknown> {
    const asDate = (v: unknown) => (v instanceof Date ? v : typeof v === 'string' && v ? new Date(v) : null);
    const createdAt = asDate(record.createdAt) ?? now;
    const updatedAt = asDate(record.updatedAt) ?? createdAt;
    const days = (from: Date) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY_MS));
    return {
        ...record,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
        createdBy: record.createdBy ?? creator,
        ageDays: days(createdAt),
        unmodifiedDays: days(updatedAt),
    };
}

/** A field's value: the record's own, else its custom field. Pure. */
export function recordValue(record: unknown, key: string): unknown {
    const r = (record ?? {}) as Record<string, unknown>;
    if (r[key] !== undefined) return r[key];
    const custom = r.customFields as Record<string, unknown> | undefined;
    return custom?.[key];
}
