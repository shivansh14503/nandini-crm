import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import type { EntityCodePrefix } from '../../utils/codeGenerator.js';
import { RELATED_LOADERS } from '../activities/activity.links.js';
import { RECORD_LINK_TARGET_MODULES, type RecordLinkTargetModule } from '../form-configs/recordLinkFields.js';
import { buildAccessScopeWhere } from '../shared/accessControl.js';
import { opportunityLabel } from '../shared/opportunityLabel.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';

/**
 * Records a custom "Record link" field can point to (Jira CRM-395 / CRM-397): `GET /api/lookups/record-targets`.
 * One search for every module with a record page, so the field's picker works the same for all of them: live records
 * the caller may view (the module's View scope), matched on the record number (prefix) or its name, most recently
 * changed first. The modules an activity's Related To offers reuse its loaders, so both pickers show the same labels.
 */

export const RECORD_TARGETS_MAX = 50;

export const recordTargetsQuerySchema = z.object({
    module: z.enum(RECORD_LINK_TARGET_MODULES, { error: `module must be one of: ${RECORD_LINK_TARGET_MODULES.join(', ')}.` }),
    search: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(RECORD_TARGETS_MAX).catch(20).default(20),
});

/** One pickable record. */
export interface RecordTarget {
    id: string;
    /** Record number (LD-0001 …); '' for modules without one (activities, referrals). */
    code: string;
    /** The name the field stores and shows. */
    label: string;
    /** What tells two records of the same name apart in the picker (usually the organization). */
    detail: string;
}

type Search = (user: AuthUser, term: string | undefined, take: number) => Promise<RecordTarget[]>;

const recent = { orderBy: [{ updatedAt: 'desc' as const }, { id: 'asc' as const }] };

/** Code-shaped text matches the record number by prefix; other text any of `columns` (contains). */
function textWhere(term: string | undefined, columns: readonly string[], code?: { prefix: EntityCodePrefix; column: string }): Record<string, unknown> {
    if (!term) return {};
    const prefixed = code ? codeSearchPrefix(term, code.prefix) : null;
    if (code && prefixed) return { [code.column]: { startsWith: prefixed } };
    return { OR: [...(code ? [code.column] : []), ...columns].map((column) => ({ [column]: { contains: term } })) };
}

/** The Related To loaders (leads, opportunities, contacts, organizations, quotations, tickets, contracts). */
const fromActivityLoader =
    (module: keyof typeof RELATED_LOADERS): Search =>
    async (user, term, take) =>
        (await RELATED_LOADERS[module].search(prisma, user, term, take)).map((t) => ({
            id: t.id,
            code: t.code,
            label: t.label,
            detail: t.organizationName,
        }));

const SEARCHES: Record<RecordLinkTargetModule, Search> = {
    leads: fromActivityLoader('leads'),
    opportunities: fromActivityLoader('opportunities'),
    contacts: fromActivityLoader('contacts'),
    organizations: fromActivityLoader('organizations'),
    quotations: fromActivityLoader('quotations'),
    tickets: fromActivityLoader('tickets'),
    contracts: fromActivityLoader('contracts'),
    // A sub-opportunity is seen by whoever can view its parent opportunity (CRM-474); matched on its own number
    // (OPP-0042-S1), Invoice No, or the parent's number / name / organization.
    async 'sub-opportunities'(user, term, take) {
        const search = term
            ? {
                  OR: [
                      { subOpportunityCode: { contains: term } },
                      { invoiceNo: { contains: term } },
                      { opportunity: textWhere(term, ['opportunityName', 'organizationName']) },
                  ],
              }
            : {};
        const rows = await prisma.subOpportunity.findMany({
            where: { isDeleted: false, opportunity: { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'view')] }, ...search },
            select: {
                id: true,
                subOpportunityCode: true,
                invoiceNo: true,
                status: true,
                opportunity: { select: { opportunityName: true, productCategoryJson: true, organizationName: true } },
            },
            ...recent,
            take,
        });
        return rows.map((r) => ({
            id: r.id,
            code: r.subOpportunityCode,
            label: r.invoiceNo ? `${r.subOpportunityCode} · ${r.invoiceNo}` : r.subOpportunityCode,
            detail: `${opportunityLabel(r.opportunity)} · ${r.status}`,
        }));
    },
    // The catalogue: every signed-in user sees every product (as GET /lookups/products).
    async products(_user, term, take) {
        const rows = await prisma.product.findMany({
            where: { isDeleted: false, ...textWhere(term, ['productName'], { prefix: 'PRD', column: 'productCode' }) },
            select: { id: true, productCode: true, productName: true, status: true },
            ...recent,
            take,
        });
        return rows.map((r) => ({ id: r.id, code: r.productCode, label: r.productName, detail: r.status === 'Active' ? '' : r.status }));
    },
    async 'development-projects'(user, term, take) {
        const rows = await prisma.developmentProject.findMany({
            where: {
                isDeleted: false,
                AND: [
                    buildAccessScopeWhere(user, 'assignedTo', 'development-projects', 'view'),
                    textWhere(term, ['organizationName', 'contact'], { prefix: 'DP', column: 'projectNumber' }),
                ],
            },
            select: { id: true, projectNumber: true, organizationName: true, contact: true },
            ...recent,
            take,
        });
        return rows.map((r) => ({ id: r.id, code: r.projectNumber, label: r.organizationName, detail: r.contact }));
    },
    async activities(user, term, take) {
        const rows = await prisma.activity.findMany({
            where: {
                isDeleted: false,
                AND: [buildAccessScopeWhere(user, 'assignedTo', 'activities', 'view'), textWhere(term, ['subject', 'organizationName'])],
            },
            select: { id: true, subject: true, organizationName: true },
            ...recent,
            take,
        });
        return rows.map((r) => ({ id: r.id, code: '', label: r.subject, detail: r.organizationName ?? '' }));
    },
    async referrals(user, term, take) {
        const rows = await prisma.referral.findMany({
            where: {
                isDeleted: false,
                AND: [buildAccessScopeWhere(user, 'assignedTo', 'referrals', 'view'), textWhere(term, ['name', 'companyName'])],
            },
            select: { id: true, name: true, companyName: true },
            ...recent,
            take,
        });
        return rows.map((r) => ({ id: r.id, code: '', label: r.name, detail: r.companyName ?? '' }));
    },
    // A document belongs to an opportunity: its access, number and name are the opportunity's.
    async documents(user, term, take) {
        const opportunity = { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'documents', 'view')] };
        const search = term
            ? {
                  OR: [
                      { documentNo: { contains: term } },
                      { opportunity: textWhere(term, ['opportunityName', 'organizationName'], { prefix: 'OPP', column: 'opportunityCode' }) },
                  ],
              }
            : {};
        const rows = await prisma.document.findMany({
            where: { opportunity, ...search },
            select: {
                id: true,
                documentNo: true,
                opportunity: { select: { opportunityCode: true, opportunityName: true, productCategoryJson: true, organizationName: true } },
            },
            ...recent,
            take,
        });
        return rows.map((r) => ({
            id: r.id,
            code: r.documentNo ?? '',
            label: r.documentNo || r.opportunity.opportunityCode,
            detail: `${r.opportunity.opportunityCode} · ${opportunityLabel(r.opportunity)}`,
        }));
    },
};

/** `GET /api/lookups/record-targets`: live records of one module the caller can view, matching `search`. */
export async function recordTargets(query: unknown, user: AuthUser): Promise<RecordTarget[]> {
    const { module, search, limit } = recordTargetsQuerySchema.parse(query ?? {});
    return SEARCHES[module](user, search || undefined, limit);
}
