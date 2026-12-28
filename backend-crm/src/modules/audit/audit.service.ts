import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuditEntityType } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { canViewActivity } from '../activities/activity.access.js';
import type { AdminAreaKey } from '../roles/adminAreas.js';
import { assertRecordAccess, hasAdminArea, type PermissionModule } from '../shared/accessControl.js';
import { displayTime, displayValue, fieldLabel, isDiff, parseChanges, type AuditEntryDto, type AuditRevisionItem } from './audit.format.js';
import { formConfigAuditService, isFormConfigsEntityType } from './formConfigAudit.service.js';
import { redactAcknowledgedIds } from '../shared/duplicateAudit.js';

export type { AuditEntryDto, AuditRevisionItem } from './audit.format.js';

/** Holders of the Monitoring admin area (Admin › Audit Log) read every record's trail (SEC-10). */
export const isAuditAdmin = (user: Pick<AuthUser, 'role'>): boolean => hasAdminArea(user, 'monitoring');

/**
 * A record trail's rows as served to `user`. The duplicates a save went ahead with (`_duplicatesAcknowledged`) name
 * other records: only audit admins get their id and number (DAT-01); everyone else keeps the rule, module, field and value.
 */
export function toTrailEntries(
    rows: readonly { id: bigint | number | string; action: string; changedBy: string; createdAt: Date; changesJson: string | null }[],
    user: Pick<AuthUser, 'role'>,
): AuditEntryDto[] {
    const fullAcks = isAuditAdmin(user);
    return rows.map((row) => {
        const changes = parseChanges(row.changesJson);
        return {
            id: String(row.id),
            action: row.action,
            changedBy: row.changedBy,
            createdAt: row.createdAt.toISOString(),
            changes: fullAcks ? changes : (redactAcknowledgedIds(changes) as typeof changes),
        };
    });
}

type OwnerColumns = { assignedTo: string | null; createdBy: string | null } | null;
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

/**
 * Row-scoped entities: a record's trail follows the record's own access rule (global role, assignee or creator).
 * Soft-deleted records are included, so an owner can still read why their record went away.
 */
const ROW_SCOPED_OWNERS: Partial<Record<AuditEntityType, { module: PermissionModule; load: (id: string) => Promise<OwnerColumns> }>> = {
    Organization: { module: 'organizations', load: (id) => prisma.organization.findUnique({ where: { id }, select: OWNER_SELECT }) },
    Contact: { module: 'contacts', load: (id) => prisma.contact.findUnique({ where: { id }, select: OWNER_SELECT }) },
    Lead: { module: 'leads', load: (id) => prisma.lead.findUnique({ where: { id }, select: OWNER_SELECT }) },
    Opportunity: { module: 'opportunities', load: (id) => prisma.opportunity.findUnique({ where: { id }, select: OWNER_SELECT }) },
    // A sub-opportunity's trail: Sub-opportunities permissions at its parent opportunity's owner and creator (CRM-639).
    SubOpportunity: {
        module: 'sub-opportunities',
        load: async (id) => (await prisma.subOpportunity.findUnique({ where: { id }, select: { opportunity: { select: OWNER_SELECT } } }))?.opportunity ?? null,
    },
    Quotation: { module: 'quotations', load: (id) => prisma.quotation.findUnique({ where: { id }, select: OWNER_SELECT }) },
    Ticket: { module: 'tickets', load: (id) => prisma.ticket.findUnique({ where: { id }, select: OWNER_SELECT }) },
    Contract: { module: 'contracts', load: (id) => prisma.contract.findUnique({ where: { id }, select: OWNER_SELECT }) },
    DevelopmentProject: { module: 'development-projects', load: (id) => prisma.developmentProject.findUnique({ where: { id }, select: OWNER_SELECT }) },
};

/**
 * Admin-area trails (sign-ins carry IP addresses; templates are admin-managed), with the admin area whose holders read
 * them besides Monitoring (SEC-10). A user may read their own User trail.
 */
const ADMIN_TRAIL_AREAS: Partial<Record<AuditEntityType, AdminAreaKey>> = {
    User: 'users',
    Role: 'users',
    SecurityGroup: 'users',
    PdfTemplate: 'customization',
    Scorecard: 'customization',
};

/** The Form Customization trail (`form-configs`) is read by the Customization area, besides Monitoring. */
const FORM_CONFIGS_TRAIL_AREA: AdminAreaKey = 'customization';

/** Whether `user` may read the admin-area trail of `entityType`: Monitoring, or the area that manages it. Pure. */
export function mayReadAdminTrail(user: Pick<AuthUser, 'role'>, entityType: AuditEntityType | 'form-configs'): boolean {
    if (isAuditAdmin(user)) return true;
    const area = entityType === 'form-configs' ? FORM_CONFIGS_TRAIL_AREA : ADMIN_TRAIL_AREAS[entityType];
    return area !== undefined && hasAdminArea(user, area);
}

/**
 * Who may read one record's trail. The Monitoring admin area reads every trail. Otherwise: row-scoped records need
 * access to the record (activities: also their invited colleagues), admin-area trails need their admin area (a user's
 * own User trail excepted), and products / referrals stay readable by any signed-in user, like the
 * records themselves.
 */
async function assertCanReadTrail(user: AuthUser, entityType: AuditEntityType, entityId: string): Promise<void> {
    if (isAuditAdmin(user)) return;
    if (ADMIN_TRAIL_AREAS[entityType] !== undefined) {
        if (mayReadAdminTrail(user, entityType)) return;
        if (entityType === 'User' && entityId === String(user.id)) return;
        throw HttpError.forbidden();
    }
    if (entityType === 'Activity') {
        // Activities extend the rule with their invited colleagues (activity.access.ts).
        const activity = await prisma.activity.findUnique({
            where: { id: entityId },
            select: { ...OWNER_SELECT, attendees: { select: { username: true } } },
        });
        if (!activity) throw HttpError.notFound('Record not found');
        if (!canViewActivity(user, activity)) throw HttpError.forbidden('You do not have permission to access or modify this record.');
        return;
    }
    const scoped = ROW_SCOPED_OWNERS[entityType];
    if (!scoped) return;
    const record = await scoped.load(entityId);
    if (!record) throw HttpError.notFound('Record not found');
    assertRecordAccess(user, record, scoped.module, 'view');
}

/** Route segment (plural or singular, any case) → stored entity type. */
const ENTITY_TYPES: Record<string, AuditEntityType> = {
    organization: 'Organization',
    organizations: 'Organization',
    contact: 'Contact',
    contacts: 'Contact',
    lead: 'Lead',
    leads: 'Lead',
    opportunity: 'Opportunity',
    opportunities: 'Opportunity',
    'sub-opportunity': 'SubOpportunity',
    'sub-opportunities': 'SubOpportunity',
    subopportunity: 'SubOpportunity',
    subopportunities: 'SubOpportunity',
    quotation: 'Quotation',
    quotations: 'Quotation',
    product: 'Product',
    products: 'Product',
    ticket: 'Ticket',
    tickets: 'Ticket',
    contract: 'Contract',
    contracts: 'Contract',
    'development-project': 'DevelopmentProject',
    'development-projects': 'DevelopmentProject',
    developmentproject: 'DevelopmentProject',
    developmentprojects: 'DevelopmentProject',
    activity: 'Activity',
    activities: 'Activity',
    referral: 'Referral',
    referrals: 'Referral',
    user: 'User',
    users: 'User',
    'pdf-template': 'PdfTemplate',
    'pdf-templates': 'PdfTemplate',
    /** Admin › List Scorecards: the id is a module key. */
    scorecard: 'Scorecard',
    scorecards: 'Scorecard',
};

export const auditParamsSchema = z.object({
    entityType: z
        .string()
        .trim()
        .transform((value) => ENTITY_TYPES[value.toLowerCase()])
        .refine((value): value is AuditEntityType => Boolean(value), {
            message: `entityType must be one of: ${[...new Set(Object.values(ENTITY_TYPES))].join(', ')}, form-configs.`,
        }),
    entityId: z.string().trim().min(1).max(50),
});

export const auditQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(500).catch(100).default(100),
});

const ACTION_TITLES: Record<string, { title: string; tag: string }> = {
    CREATE: { title: 'Record created', tag: 'Created' },
    DELETE: { title: 'Record deleted', tag: 'Deleted' },
    CONVERT: { title: 'Lead converted', tag: 'Converted' },
    IMPORT: { title: 'Imported', tag: 'Imported' },
    IMPORT_UNDO: { title: 'Import undone', tag: 'Imported' },
    LOGIN: { title: 'Signed in', tag: 'Login' },
    LOGIN_FAILED: { title: 'Failed sign-in attempt', tag: 'Security' },
    LOGOUT: { title: 'Signed out', tag: 'Logout' },
    ACCESS_DENIED: { title: 'Access refused', tag: 'Security' },
    RESTORE: { title: 'Record restored', tag: 'Restored' },
    SET_DEFAULT: { title: 'Set as default template', tag: 'Default' },
    DUPLICATE: { title: 'Duplicated', tag: 'Created' },
    PUBLISH: { title: 'Published', tag: 'Published' },
    DISCARD_DRAFT: { title: 'Unpublished changes discarded', tag: 'Draft' },
    PDF_GENERATED: { title: 'PDF generated', tag: 'PDF' },
    PASSWORD_CHANGE: { title: 'Password changed', tag: 'Security' },
    PASSWORD_RESET: { title: 'Password reset by an admin', tag: 'Security' },
    INVITE_SENT: { title: 'Set-password link emailed', tag: 'Security' },
    PASSWORD_SET: { title: 'Password set from a set-password link', tag: 'Security' },
    ACCOUNT_LOCKED: { title: 'Account locked after wrong passwords', tag: 'Security' },
    ACCOUNT_UNLOCKED: { title: 'Account unlocked by an admin', tag: 'Security' },
    SESSION_REVOKE: { title: 'Session signed out', tag: 'Security' },
    SEND_INVITES: { title: 'Calendar invitations sent', tag: 'Invitations' },
    PURGE: { title: 'Logged emails deleted', tag: 'Purged' },
    MASS_ACTION: { title: 'Mass update run', tag: 'Mass update' },
    SECURITY_ALERT: { title: 'Security alert raised', tag: 'Security' },
    SECURITY_ALERT_ACK: { title: 'Security alert acknowledged', tag: 'Security' },
    SECURITY_ALERT_RESOLVE: { title: 'Security alert resolved', tag: 'Security' },
    VIRUS_FOUND: { title: 'Virus found in a file', tag: 'Security' },
    VIEW: { title: 'Activity viewed', tag: 'Security' },
    PRINT: { title: 'Page printed', tag: 'Security' },
};

const EMAIL_RESULT_LABELS: Record<string, string> = {
    valid: 'Valid',
    risky: 'Risky',
    invalid: 'Invalid',
    undecided: 'Undecided',
    unchecked: 'Not checked',
};
const emailResultLabel = (value: unknown) => EMAIL_RESULT_LABELS[String(value)] ?? displayValue(value);

/** One timeline item per changed field for updates; one item for every other action. */
function toRevisions(entry: AuditEntryDto, time: string): AuditRevisionItem[] {
    const base = { author: entry.changedBy, time };
    const changes = (entry.changes ?? {}) as Record<string, unknown>;

    // An email check result (emailCheckAudit.ts): "Email checked: a@b.com · Not checked → Invalid".
    if (typeof changes.email === 'string' && isDiff(changes.verificationStatus)) {
        const accepted = changes.reason === 'admin_accepted';
        return [
            {
                ...base,
                title: `${accepted ? 'Email accepted' : 'Email checked'}: ${changes.email}`,
                from: emailResultLabel(changes.verificationStatus.from),
                to: emailResultLabel(changes.verificationStatus.to),
                note: !accepted && typeof changes.reason === 'string' ? fieldLabel(changes.reason.replace(/_/g, ' ')) : undefined,
                tag: 'Email check',
            },
        ];
    }

    if (entry.action === 'UPDATE' || entry.action === 'STATUS_CHANGE' || entry.action === 'FOLLOW_UP') {
        const note = typeof changes.reason === 'string' ? changes.reason : undefined;
        if (entry.action === 'FOLLOW_UP') {
            // The `followUp` block isn't a field diff: the record's Follow-up History panel reads it.
            const items = Object.entries(changes)
                .filter(([, value]) => isDiff(value))
                .map(([field, value]) => {
                    const diff = value as { from: unknown; to: unknown };
                    return { ...base, title: `${fieldLabel(field)} updated`, from: displayValue(diff.from), to: displayValue(diff.to), tag: 'Follow-up' };
                });
            return items.length > 0 ? items : [{ ...base, title: 'Follow-up recorded', tag: 'Follow-up' }];
        }
        const items = Object.entries(changes)
            .filter(([, value]) => isDiff(value))
            .map(([field, value]) => {
                const diff = value as { from: unknown; to: unknown };
                return { ...base, title: `${fieldLabel(field)} updated`, from: displayValue(diff.from), to: displayValue(diff.to), tag: 'Updated', note };
            });
        return items.length > 0 ? items : [{ ...base, title: 'Record updated', tag: 'Updated', note }];
    }

    if (entry.action === 'RSVP') {
        // An invited colleague's reply: the attendee list before / after (activity.service.ts respond).
        const items = Object.entries(changes)
            .filter(([, value]) => isDiff(value))
            .map(([field, value]) => {
                const diff = value as { from: unknown; to: unknown };
                return { ...base, title: `${fieldLabel(field)} updated`, from: displayValue(diff.from), to: displayValue(diff.to), tag: 'Reply' };
            });
        return items.length > 0 ? items : [{ ...base, title: 'Replied to invitation', tag: 'Reply' }];
    }

    const known = ACTION_TITLES[entry.action] ?? { title: entry.action, tag: entry.action };
    if (entry.action === 'CONVERT' && isDiff(changes.status)) {
        return [{ ...base, ...known, from: displayValue(changes.status.from), to: displayValue(changes.status.to) }];
    }
    if (entry.action === 'MASS_ACTION' && changes.entity === 'leaver') {
        // A leaver record transfer on the user's own trail (SEC-11): when it was started, and how it ended.
        const counts = (['succeeded', 'skipped', 'failed'] as const)
            .filter((key) => typeof changes[key] === 'number' && (changes[key] as number) > 0)
            .map((key) => `${changes[key] as number} ${key === 'succeeded' ? 'moved' : key}`);
        const title =
            changes.outcome === 'queued'
                ? 'Record transfer started'
                : changes.outcome === 'cancelled'
                  ? 'Record transfer cancelled'
                  : changes.outcome === 'failed'
                    ? 'Record transfer stopped'
                    : 'Record transfer finished';
        const total = typeof changes.total === 'number' ? `${changes.total} records` : '';
        const note = [typeof changes.summary === 'string' ? changes.summary : '', changes.outcome === 'queued' ? total : counts.join(', ')].filter(Boolean).join(' · ');
        return [{ ...base, title, tag: 'Record transfer', note: note || undefined }];
    }
    if (entry.action === 'PUBLISH' && isDiff(changes.publishedVersionNo) && typeof changes.publishedVersionNo.to === 'number') {
        // A PDF template published (CRM-366): its new version number and the note typed at Publish.
        return [{ ...base, ...known, title: `Published version ${changes.publishedVersionNo.to}`, note: typeof changes.note === 'string' ? changes.note : undefined }];
    }
    if (entry.action === 'PDF_GENERATED' && typeof changes.templateName === 'string') {
        return [{ ...base, ...known, note: `Template: ${changes.templateName}` }];
    }
    if (entry.action === 'SESSION_REVOKE') {
        const signedOut = typeof changes.signedOutSessions === 'number' ? changes.signedOutSessions : undefined;
        const note =
            changes.scope === 'others'
                ? `All other sessions${signedOut !== undefined ? ` (${signedOut})` : ''}`
                : changes.scope === 'admin_all'
                  ? `Every session, by an admin${signedOut !== undefined ? ` (${signedOut})` : ''}`
                  : changes.scope === 'admin_one'
                    ? 'One session, by an admin'
                    : 'One other session';
        return [{ ...base, ...known, note }];
    }
    return [{ ...base, ...known }];
}

export const auditLogService = {
    /**
     * Newest first: raw entries plus timeline items ready for `AuditTrailTimeline`.
     * `form-configs` is the Form Customization trail: `entityId` is a module key, `shared`, or `all`.
     */
    async forEntity(params: unknown, query: unknown, user: AuthUser) {
        const { limit } = auditQuerySchema.parse(query ?? {});
        if (isFormConfigsEntityType(params)) {
            if (!mayReadAdminTrail(user, 'form-configs')) throw HttpError.forbidden();
            return formConfigAuditService.forScope(params, limit);
        }

        const { entityType, entityId } = auditParamsSchema.parse(params);
        await assertCanReadTrail(user, entityType, entityId);
        const [rows, formats] = await Promise.all([
            prisma.auditLog.findMany({
                where: { entityType, entityId },
                // id is write order; served by the (entityType, entityId, id) index.
                orderBy: { id: 'desc' },
                take: limit,
            }),
            companyFormatsService.load(),
        ]);

        const entries = toTrailEntries(rows, user);

        return {
            entityType,
            entityId,
            entries,
            revisions: entries.flatMap((entry, index) => toRevisions(entry, displayTime(rows[index].createdAt, formats))),
        };
    },
};
