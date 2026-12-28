import type { Query, QueryClient } from '@tanstack/react-query';
import type { CrmSyncEventDetail } from '@/services/crmSync';
import { FORM_CONFIG_SYNC_ENTITY } from '@/services/formConfig.service';
import { DRAWER_LAYOUT_SYNC_ENTITY } from '@/services/drawerLayout.service';
import { MASTER_DATA_SYNC_ENTITY } from '@/services/masterData.service';
import { COMPANY_FORMATS_SYNC_ENTITY } from '@/services/companyFormats.service';
import { COMPANY_SETTINGS_SYNC_ENTITY } from '@/services/companySettings.service';
import { ROLE_ADMIN_ENDPOINT } from '@/services/role.service';
import { SECURITY_GROUP_ADMIN_ENDPOINT } from '@/services/securityGroup.service';
import { queryKeys, queryEntityFromSync, type EntityQueryKeys, type QueryEntity } from './queryKeys';
import { auditLogKeys, type AuditEntityType } from './useAuditLogs';
import { MASTER_DATA_QUERY_KEY } from './useMasterData';
import { FORM_CONFIGS_QUERY_KEY } from './useFormConfigs';
import { DRAWER_LAYOUTS_QUERY_KEY } from './useDrawerLayouts';
import { COMPANY_FORMATS_QUERY_KEY } from './useCompanyFormats';
import { COMPANY_SETTINGS_QUERY_KEY } from './useCompanySettings';
import { ROLES_QUERY_KEY } from './useRoles';
import { SECURITY_GROUPS_QUERY_KEY } from './useSecurityGroups';
import { GLOBAL_SEARCH_QUERY_KEY } from './useGlobalSearch';
import { CUSTOMER_360_KEY } from './useCustomer360';
import { EMPLOYEE_360_KEY } from './useEmployee360';
import { findCachedListRow, isSavedRecord, writeRecordToCache } from './recordCache';

/**
 * What a CRM write (`notifyCrmUpdate`, this tab or another) refreshes (CRM-157). A module write refreshes that
 * module's lists, summaries and counts, the written record (taken from the write's answer in this tab, refetched by
 * id in other tabs) and its revision trail, plus the other modules whose rows it changes. Never every query of the
 * app: an entity with no keys of its own maps to the keys it changes, or refreshes nothing.
 *
 * `invalidateQueries` refetches the queries on screen now; the others are marked stale and refetch when next shown.
 */
export function applyCrmUpdate(queryClient: QueryClient, detail: CrmSyncEventDetail): void {
    const { entity } = detail;
    const invalidate = (queryKey: readonly unknown[], refetchType?: 'all' | 'none') => void queryClient.invalidateQueries({ queryKey, refetchType });

    // Admin form / dropdown changes only affect the configuration queries.
    if (entity === FORM_CONFIG_SYNC_ENTITY) {
        invalidate(FORM_CONFIGS_QUERY_KEY);
        // Create Quote asks for the opportunity's required fields (CRM-279).
        invalidate(QUOTE_READINESS_KEY);
        return;
    }
    if (entity === DRAWER_LAYOUT_SYNC_ENTITY) return invalidate(DRAWER_LAYOUTS_QUERY_KEY);
    // Admin › Company formats: refetch even where nothing observes the query, so the display store updates.
    if (entity === COMPANY_FORMATS_SYNC_ENTITY) return invalidate(COMPANY_FORMATS_QUERY_KEY, 'all');
    // Admin › Company Details: records saved without a company state take the GST split, so their totals change too.
    // Its companies (CRM-195) are the Issuing Company options, so the form configuration refreshes too.
    if (entity === COMPANY_SETTINGS_SYNC_ENTITY) {
        invalidate(COMPANY_SETTINGS_QUERY_KEY);
        invalidate(FORM_CONFIGS_QUERY_KEY);
        invalidate(queryKeys.opportunities.all);
        invalidate(queryKeys.quotations.all);
        return;
    }
    // Writes that change the user directory / masters behind the lookups (e.g. a user's company email).
    if (entity === MASTER_DATA_SYNC_ENTITY) return invalidate(MASTER_DATA_QUERY_KEY);
    // Admin › Roles / Security Groups (other tabs; the writing tab's mutation hooks refresh their own screens).
    if (entity === ROLE_ADMIN_ENDPOINT) {
        invalidate(ROLES_QUERY_KEY);
        invalidate(queryKeys.users.all);
        invalidate(MASTER_DATA_QUERY_KEY, 'all');
        return;
    }
    if (entity === SECURITY_GROUP_ADMIN_ENDPOINT) {
        invalidate(SECURITY_GROUPS_QUERY_KEY);
        invalidate(queryKeys.users.all);
        // Who the user pickers list and offer to assign follows the groups (Admin › Assignment rules).
        invalidate(MASTER_DATA_QUERY_KEY, 'all');
        return;
    }
    // A lead conversion writes the lead and the organization, contact, opportunity (with its document and follow-up
    // activity) it creates or links.
    if (entity === LEAD_CONVERSION_SYNC_ENTITY) {
        LEAD_CONVERSION_WRITES.forEach((key) => invalidate(queryKeys[key].all));
        invalidate(auditLogKeys.all);
        invalidate(GLOBAL_SEARCH_QUERY_KEY);
        invalidate(CUSTOMER_360_KEY);
        invalidate(EMPLOYEE_360_KEY);
        invalidate(queryKeys.related.all, NONE);
        return;
    }

    const key = queryEntityFromSync(entity);
    // An entity without query keys has nothing cached to refresh.
    if (!key) return;
    const keys = queryKeys[key];
    if (!isEntityKeys(keys)) {
        // Namespaces without list / detail levels (notifications, users, integrations, booking links…) are small.
        invalidate(keys.all);
    } else {
        // Before the cache takes the saved record: a rename is told apart by the name the cache held.
        const renamed = renamedRecord(queryClient, key, keys, detail);
        refreshModule(queryClient, keys, detail);
        // Records that copy this one's name (organization / contact / referral renames, nameSync.ts on the server):
        // forms and drawers read the cached record (CRM-157), so a rename refetches the copies on screen; any other
        // write of the module only marks them stale (refetched when next shown).
        NAME_COPIED_INTO[key]?.forEach((copy) => {
            invalidate(queryKeys[copy].details(), renamed ? undefined : NONE);
            invalidate(queryKeys[copy].lists(), renamed ? undefined : NONE);
        });
        // Global search hits show names and drop deleted records; the Related tabs on screen refresh themselves
        // (useRelatedRecords), the others are marked stale so they refetch when next opened.
        invalidate(GLOBAL_SEARCH_QUERY_KEY);
        invalidate(queryKeys.related.all, NONE);
        // The 360 pages count and list the records of nearly every module (CRM-717, CRM-745).
        invalidate(CUSTOMER_360_KEY);
        invalidate(EMPLOYEE_360_KEY);
    }

    // Opportunities write their document (Documentation section): the Documents list follows them.
    if (key === 'opportunities') invalidate(queryKeys.documents.all);
    // A document added, changed or deleted in Documents is its opportunity's Documentation section (CRM-693).
    if (key === 'documents') {
        invalidate(queryKeys.opportunities.details());
        invalidate(queryKeys.opportunities.lists());
        invalidate(auditLogKeys.all);
    }
    // Products show how many opportunities carry them (Usage): line item and stage changes move the counts.
    if (key === 'opportunities') invalidate(queryKeys.products.all);
    // A new Sales Stage moves the opportunity's quotations to the matching Quote Stage (quotation.stageRules on the
    // server, CRM-102), so their lists and drawers refetch.
    if (key === 'opportunities') invalidate(queryKeys.quotations.all);
    // A new quotation on an opportunity that has one moves the earlier quotations to "Revised" (CRM-102).
    if (key === 'quotations') invalidate(queryKeys.quotations.details());
    // The Opportunities list rows carry Quote Created / Quote Sent (worked out on the server from quotations), and a
    // new quotation moves its opportunity to "Proposal/Price Quote" (quotation.service advanceOpportunityStage,
    // audited on the opportunity). The opportunity's form reads its cached record (CRM-157): it must not keep (and
    // save back) the old Sales Stage.
    if (key === 'quotations') {
        invalidate(queryKeys.opportunities.lists());
        const opportunityId = quotationOpportunityId(detail.record);
        if (opportunityId) {
            invalidate(queryKeys.opportunities.detail(opportunityId));
            invalidate(auditLogKeys.entity('opportunities', opportunityId));
        } else {
            invalidate(queryKeys.opportunities.details());
        }
    }
    // A sub-opportunity bills its parent's lines (CRM-473): the parents' Billing cards and the editor's totals follow.
    // A parent's save refreshes its Draft sub-opportunities (the parent's details and terms) on the server.
    if (key === 'subOpportunities') {
        invalidate([...queryKeys.opportunities.all, 'billing']);
        invalidate([...queryKeys.opportunities.all, 'sub-opportunity-preview']);
    }
    if (key === 'opportunities') invalidate(queryKeys.subOpportunities.all);
    // The Contacts list rows carry Location (worked out on the server from the contact's organization).
    if (key === 'organizations') invalidate(queryKeys.contacts.lists());
    // Create Quote needs the organization's complete address (CRM-279).
    if (key === 'organizations') invalidate(QUOTE_READINESS_KEY);
    // Lead / opportunity saves write their follow-up activity (Calendar Phase 2 P2-4): every activity query (lists,
    // Activities tabs, calendar) follows them. The calendar also shows contract renewals.
    if (key === 'leads' || key === 'opportunities') invalidate(queryKeys.activities.all);
    else if (key === 'contracts') invalidate([...queryKeys.activities.all, 'calendar']);
    // Calendar sync rows show on Admin › Integrations › People, and admin changes (provider, People choice) change the user's own status.
    if (key === 'calendarConnections') invalidate(queryKeys.integrations.all);
    if (key === 'integrations') invalidate(queryKeys.calendarConnections.all);
}

/** Every opportunity's Create Quote prerequisites (`queryKeys.opportunities.quoteReadiness`). */
const QUOTE_READINESS_KEY = [...queryKeys.opportunities.all, 'quote-readiness'] as const;

/** `notifyCrmUpdate` entity of a lead conversion (leadConversion.service). */
export const LEAD_CONVERSION_SYNC_ENTITY = 'leadConversion';
const LEAD_CONVERSION_WRITES: readonly QueryEntity[] = ['leads', 'organizations', 'contacts', 'opportunities', 'documents', 'products', 'activities'];

/** `refetchType` that only marks queries stale: they refetch when next shown, nothing is fetched now. */
const NONE = 'none' as const;

type EntityModule = { [K in QueryEntity]: (typeof queryKeys)[K] extends EntityQueryKeys ? K : never }[QueryEntity];

/** Modules whose rows store a copy of a record's name, and the field holding that name (backend shared/nameSync.ts). */
const NAME_COPIED_INTO: Partial<Record<QueryEntity, readonly EntityModule[]>> = {
    organizations: ['contacts', 'opportunities', 'quotations', 'tickets', 'contracts', 'development-projects', 'activities'],
    contacts: ['opportunities', 'quotations', 'tickets', 'contracts', 'development-projects', 'activities'],
    referrals: ['leads', 'opportunities'],
};
const NAME_FIELD: Partial<Record<QueryEntity, string>> = { organizations: 'organizationName', contacts: 'name', referrals: 'name' };

/**
 * Whether this tab's write renamed the record (only for modules whose name other records copy). Compared with the
 * cached record or list row; an update of a record this tab had no copy of counts as a rename. Other tabs (no record)
 * can't tell: false.
 */
function renamedRecord(queryClient: QueryClient, key: QueryEntity, keys: EntityQueryKeys, { id, record }: CrmSyncEventDetail): boolean {
    const field = NAME_FIELD[key];
    if (!field || !id || !isSavedRecord(record)) return false;
    const before =
        (queryClient.getQueryData(keys.detail(id)) as Record<string, unknown> | null | undefined) ??
        findCachedListRow<Record<string, unknown>>(queryClient, keys, id);
    if (!before || !(field in before)) return true;
    return before[field] !== (record as Record<string, unknown>)[field];
}

/** The opportunity a saved quotation belongs to, when the write's answer is on hand (this tab). */
function quotationOpportunityId(record: unknown): string | undefined {
    if (!isSavedRecord(record)) return undefined;
    const opportunityId = (record as { opportunityId?: unknown }).opportunityId;
    return typeof opportunityId === 'string' && opportunityId ? opportunityId : undefined;
}

/** Second key segments that a record write never changes: the detail (handled by id) and fixed settings. */
const NOT_REFRESHED_BY_WRITES = new Set(['detail', 'meta', 'video-options']);

function isEntityKeys(keys: unknown): keys is EntityQueryKeys {
    return typeof (keys as Partial<EntityQueryKeys>).details === 'function';
}

/**
 * One module's records were written. The written record: the write's answer goes into the cache (this tab), or the
 * record is refetched by id (other tabs, deletes, writes that return nothing); a write without an id (bulk delete,
 * import, bulk status) refreshes every cached record of the module. Lists, summaries, counts, rows by id and lookups
 * always refresh: sort, filter, pill membership and counts can change.
 */
function refreshModule(queryClient: QueryClient, keys: EntityQueryKeys, { id, record }: CrmSyncEventDetail): void {
    if (isSavedRecord(record)) {
        writeRecordToCache(queryClient, keys, record);
        // The write answered for another id than it was sent to: refresh the one it was sent to as well.
        if (id && id !== record.id) void queryClient.invalidateQueries({ queryKey: keys.detail(id) });
    } else if (id) void queryClient.invalidateQueries({ queryKey: keys.detail(id) });
    else void queryClient.invalidateQueries({ queryKey: keys.details() });

    void queryClient.invalidateQueries({
        queryKey: keys.all,
        predicate: (query: Query) => !NOT_REFRESHED_BY_WRITES.has(String(query.queryKey[1])),
    });

    // The record's revision trail (Changes tab, follow-up history) refetches if it is on screen. Other trails (a
    // follow-up activity, records renamed with an organization) are only marked stale: they refetch when next shown.
    const recordId = id ?? (isSavedRecord(record) ? record.id : undefined);
    if (recordId) void queryClient.invalidateQueries({ queryKey: auditLogKeys.entity(keys.all[0] as AuditEntityType, recordId) });
    void queryClient.invalidateQueries({ queryKey: auditLogKeys.all, refetchType: 'none' });
}
