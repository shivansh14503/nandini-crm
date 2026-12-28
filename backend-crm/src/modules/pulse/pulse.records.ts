import { prisma } from '../../config/prisma.js';
import type { AuditEntityType } from '../../services/auditCatalog.js';
import { labelKey, resolveLabels } from '../../services/auditLabels.js';
import type { AuthUser } from '../../types/user.types.js';
import { activityListQueries } from '../activities/activity.listQuery.js';
import { contactListQueries } from '../contacts/contact.listQuery.js';
import { contractListQueries } from '../contracts/contract.listQuery.js';
import { devProjectListQueries } from '../development-projects/devProject.listQuery.js';
import { documentListQueries } from '../documents/document.listQuery.js';
import { leadListQueries } from '../leads/lead.listQuery.js';
import { opportunityListQueries } from '../opportunities/opportunity.listQuery.js';
import { organizationListQueries } from '../organizations/organization.listQuery.js';
import { productListQueries } from '../products/product.listQuery.js';
import { quotationListQueries } from '../quotations/quotation.listQuery.js';
import { referralListQueries } from '../referrals/referral.listQuery.js';
import type { ListQueries } from '../shared/listQuery/listEngine.js';
import { subOpportunityListQueries } from '../sub-opportunities/subOpportunity.listQuery.js';
import { ticketListQueries } from '../tickets/ticket.listQuery.js';
import { isRecordModule, type RecordModule } from './pulse.places.js';
import type { PulseRecord } from './pulse.types.js';

/**
 * The names of the records on the Pulse screens. Seeing what somebody does isn't seeing the records they do it on: a name
 * is given only for a record the viewer may open themselves, any other is "a lead" without a name or a link.
 */

const QUERIES: Readonly<Record<RecordModule, Pick<ListQueries, 'visibleIds'>>> = {
    leads: leadListQueries,
    opportunities: opportunityListQueries,
    'sub-opportunities': subOpportunityListQueries,
    quotations: quotationListQueries,
    organizations: organizationListQueries,
    contacts: contactListQueries,
    tickets: ticketListQueries,
    contracts: contractListQueries,
    'development-projects': devProjectListQueries,
    activities: activityListQueries,
    documents: documentListQueries,
    products: productListQueries,
    referrals: referralListQueries,
};

/** What the audit log calls the records of a module. A document is named here: the audit log files it under its opportunity. */
const ENTITIES: Readonly<Record<Exclude<RecordModule, 'documents'>, AuditEntityType>> = {
    leads: 'Lead',
    opportunities: 'Opportunity',
    'sub-opportunities': 'SubOpportunity',
    quotations: 'Quotation',
    organizations: 'Organization',
    contacts: 'Contact',
    tickets: 'Ticket',
    contracts: 'Contract',
    'development-projects': 'DevelopmentProject',
    activities: 'Activity',
    products: 'Product',
    referrals: 'Referral',
};

export interface RecordKey {
    module: string;
    id: string;
}

export type RecordNames = (module: string, id: string | null) => PulseRecord;

const keyOf = (module: string, id: string) => `${module}:${id.toLowerCase()}`;

async function namesOf(module: RecordModule, ids: string[]): Promise<Map<string, string | null>> {
    if (module === 'documents') {
        const rows = await prisma.document.findMany({ where: { id: { in: ids } }, select: { id: true, documentNo: true, opportunity: { select: { organizationName: true } } } });
        return new Map(rows.map((row) => [row.id.toLowerCase(), row.documentNo || row.opportunity.organizationName]));
    }
    const entityType = ENTITIES[module];
    const labels = await resolveLabels(
        prisma,
        ids.map((entityId) => ({ entityType, entityId })),
    );
    return new Map(ids.map((id) => [id.toLowerCase(), labels.get(labelKey(entityType, id))?.label ?? null]));
}

/** Those of the records `keys` that `viewer` may open, by module. */
export async function visibleRecords(keys: Iterable<RecordKey>, viewer: AuthUser): Promise<Map<RecordModule, string[]>> {
    const byModule = new Map<RecordModule, Set<string>>();
    for (const { module, id } of keys) {
        if (!isRecordModule(module)) continue;
        byModule.set(module, (byModule.get(module) ?? new Set()).add(id));
    }
    return new Map(await Promise.all([...byModule].map(async ([module, ids]) => [module, await QUERIES[module].visibleIds([...ids], viewer, 'view')] as const)));
}

/** The records `keys` as `viewer` may see them. */
export async function recordNames(keys: Iterable<RecordKey>, viewer: AuthUser): Promise<RecordNames> {
    const names = new Map<string, { id: string; name: string | null }>();
    await Promise.all(
        [...(await visibleRecords(keys, viewer))].map(async ([module, visible]) => {
            if (visible.length === 0) return;
            const found = await namesOf(module, visible);
            for (const id of visible) names.set(keyOf(module, id), { id, name: found.get(id.toLowerCase()) ?? null });
        }),
    );
    return (module, id) => {
        const known = id === null ? undefined : names.get(keyOf(module, id));
        return { module, id: known?.id ?? null, name: known?.name ?? null };
    };
}
