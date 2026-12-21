import React, { useMemo } from 'react';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import CallSplitOutlinedIcon from '@mui/icons-material/CallSplitOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import { QuotationIcon } from '@/components/common/QuotationIcon';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import MailOutlineRoundedIcon from '@mui/icons-material/MailOutlineRounded';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import type { RelatedModuleItem } from '@/components/common/Drawer/RelatedModulesSidebar';
import type { AuditRevisionItem } from '@/components/common/Drawer/types';
import { useEntityAuditLogs, type AuditEntityType } from '@/hooks/queries';
import { useRecordActivities } from '@/hooks/queries/useActivities';
import { useSentRecordEmails } from '@/hooks/queries/useCustomerEmails';
import { useRecordEmails } from '@/hooks/queries/useEmailLogs';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useRelatedRecords } from '@/hooks/queries/useRelatedRecords';
import { RELATED_MODULES_OF, type RelatedModuleKey, type RelatedSummary } from '@/services/related.service';
import type { Activity, ActivityRelatedModule } from '@/types/activity.types';
import type { CustomerEmailModule } from '@/types/customerEmail.types';
import type { EmailLogModule } from '@/types/emailLog.types';
import type { CrmModuleKey, FormConfigsPayload } from '@/types/formConfig.types';
import type { Ticket } from '@/types/ticket.types';
import { useEmailLoggingOn } from '@/utils/emailLogging';
import { fmtInstantDay, getDisplayFormats } from '@/utils/formats';

export type CrmEntityType =
    | 'organization'
    | 'contact'
    | 'lead'
    | 'opportunity'
    /** A sub-opportunity's record page (CRM-660); its submodules are set on the Opportunities form. */
    | 'sub-opportunity'
    | 'product'
    | 'quotation'
    | 'ticket'
    | 'contract'
    | 'referral';

export type RelatedRecordRow = Record<string, unknown>;

/** A submodule of a detail view's sidebar (Form Builder › Submodules lists the same ones). */
export interface SubmoduleDef {
    /** The sidebar's id, also the key stored in the form's Submodules setting (backend submodules.setting.ts). */
    id: string;
    label: string;
    icon: React.ReactNode;
}

/**
 * Every submodule of the application, in the order a form's extra ones are offered (backend SUBMODULE_IDS lists the
 * same ids). Each form's Submodules tab offers the ones that fit it (`submoduleFits`); a submodule not in the form's
 * built-in list starts off.
 *
 * `history` is Email History, the record's emails; the record's change log is `changes` (CRM-299). Until that
 * release `history` was the change log, so a setting saved before it is read as both (`orderedSubmodules`).
 */
export const SUBMODULE_CATALOG: readonly SubmoduleDef[] = [
    { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
    { id: 'notes', label: 'Notes', icon: <StickyNote2OutlinedIcon /> },
    { id: 'history', label: 'Email History', icon: <MailOutlineRoundedIcon /> },
    { id: 'changes', label: 'Changes', icon: <HistoryOutlinedIcon /> },
    { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
    { id: 'member-organizations', label: 'Member Organizations', icon: <AccountTreeOutlinedIcon /> },
    // The organizations a partner gave us: those naming it as Partner Company, or whose converted leads did (CRM-659, CRM-663).
    { id: 'customers', label: 'Customers', icon: <HandshakeOutlinedIcon /> },
    { id: 'contacts', label: 'Contacts', icon: <PeopleOutlinedIcon /> },
    { id: 'leads', label: 'Leads', icon: <PersonAddAlt1OutlinedIcon /> },
    { id: 'opportunities', label: 'Opportunities', icon: <TrendingUpOutlinedIcon /> },
    { id: 'sub-opportunities', label: 'Sub-opportunities', icon: <CallSplitOutlinedIcon /> },
    { id: 'quotations', label: 'Quotations', icon: <QuotationIcon /> },
    { id: 'products', label: 'Products', icon: <Inventory2OutlinedIcon /> },
    { id: 'contracts', label: 'Contracts', icon: <HistoryEduOutlinedIcon /> },
    { id: 'tickets', label: 'Tickets', icon: <ConfirmationNumberOutlinedIcon /> },
    { id: 'documents', label: 'Documents', icon: <FolderOutlinedIcon /> },
];

/** Each detail view's built-in submodules, in order: shown until an admin changes the form's Submodules tab. */
export const BUILT_IN_SUBMODULES: Record<CrmEntityType, readonly string[]> = {
    // Customers: the organizations naming it Partner Company, or whose converted leads did (CRM-659, CRM-663).
    organization: ['activities', 'tickets', 'contacts', 'contracts', 'changes', 'leads', 'opportunities', 'member-organizations', 'customers', 'documents', 'products', 'quotations'],
    // Leads: the converted leads that created or linked the contact / opportunity (CRM-493).
    contact: ['activities', 'tickets', 'contracts', 'organizations', 'opportunities', 'leads', 'quotations', 'history', 'changes'],
    // Organizations, Contacts and Opportunities list what Convert Lead created or linked (CRM-386).
    lead: ['activities', 'notes', 'history', 'changes', 'organizations', 'contacts', 'opportunities'],
    // Sub-opportunities: the parts the deal is billed in (CRM-621).
    opportunity: ['activities', 'quotations', 'sub-opportunities', 'contracts', 'contacts', 'organizations', 'leads', 'products', 'history', 'changes'],
    // The opportunity's, in its order, without Sub-opportunities and Changes (CRM-660; Email History CRM-667).
    'sub-opportunity': ['activities', 'quotations', 'contracts', 'contacts', 'organizations', 'leads', 'products', 'history'],
    quotation: ['activities', 'products', 'opportunities', 'organizations', 'contacts', 'history', 'changes'],
    ticket: ['activities', 'organizations', 'contacts', 'history', 'changes'],
    contract: ['activities', 'organizations', 'contacts', 'opportunities', 'changes'],
    product: ['quotations', 'opportunities', 'organizations', 'documents', 'changes'],
    // Customers: the organizations naming it Referred By, or whose converted leads did (CRM-659, CRM-663).
    referral: ['customers', 'history', 'changes'],
};

/**
 * The submodule that lists a detail view's own module. A module is never its own submodule (CRM-299). A referral has
 * no Referrals submodule.
 */
export const OWN_SUBMODULE: Partial<Record<CrmEntityType, string>> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    'sub-opportunity': 'sub-opportunities',
    product: 'products',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
};

/**
 * Where a record's Email History comes from: the emails sent from it in the CRM (`sent`, COM-01) and, while email
 * logging is on, the ones logged from employees' mailboxes (`logged`). Records with neither have no Email History.
 * A sub-opportunity shows its parent opportunity's (CRM-667, `listsRecordId`): no email is sent from a sub-opportunity.
 */
export const EMAIL_HISTORY_OF: Partial<Record<CrmEntityType, { sent: CustomerEmailModule; logged?: EmailLogModule }>> = {
    lead: { sent: 'leads', logged: 'leads' },
    contact: { sent: 'contacts', logged: 'contacts' },
    opportunity: { sent: 'opportunities', logged: 'opportunities' },
    'sub-opportunity': { sent: 'opportunities', logged: 'opportunities' },
    quotation: { sent: 'quotations' },
    ticket: { sent: 'tickets' },
    referral: { sent: 'referrals', logged: 'referrals' },
};

/**
 * The submodules a referral's detail view can list: the customers it gave us (CRM-659), its emails (CRM-666) and its
 * change log.
 */
const REFERRAL_SUBMODULES: readonly string[] = ['customers', 'history', 'changes'];

/**
 * The submodules a sub-opportunity's record page can list (CRM-660, backend `SUB_OPPORTUNITY_SUBMODULES`): the
 * opportunity's without Sub-opportunities (its own module) and Changes (CRM-620). Contacts, Organizations and Products
 * are its own (the details and lines it shows); Activities, Quotations, Contracts, Leads and Email History (CRM-667)
 * are its parent opportunity's, as none are made or sent from a sub-opportunity.
 */
const SUB_OPPORTUNITY_SUBMODULES: readonly string[] = ['activities', 'quotations', 'contracts', 'contacts', 'organizations', 'leads', 'products', 'history'];

/**
 * Whether a detail view can list the submodule at all: never its own module, Email History only where emails exist,
 * Sub-opportunities only on an opportunity (the parts it is billed in, CRM-621), and Customers only on an organization
 * or a referral (the ones a partner or a referral gave us), which lists nothing else (CRM-659).
 */
export function submoduleFits(entityType: CrmEntityType, id: string): boolean {
    if (id === OWN_SUBMODULE[entityType]) return false;
    if (entityType === 'referral') return REFERRAL_SUBMODULES.includes(id);
    if (entityType === 'sub-opportunity') return SUB_OPPORTUNITY_SUBMODULES.includes(id);
    if (id === 'sub-opportunities') return entityType === 'opportunity';
    if (id === 'customers') return entityType === 'organization';
    if (id === 'history') return Boolean(EMAIL_HISTORY_OF[entityType]);
    return true;
}

/** The Form Builder form of each detail view (a sub-opportunity's is the Opportunities form, CRM-660). */
export const FORM_OF_ENTITY: Record<CrmEntityType, CrmModuleKey> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    'sub-opportunity': 'opportunities',
    product: 'products',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
    referral: 'referrals',
};

/**
 * The detail view of a Form Builder form, or null when the form has none (no Submodules tab). The Opportunities form's
 * is the opportunity's; its sub-opportunities' is picked on the tab ("Submodules of", CRM-660).
 */
export function entityOfForm(module: CrmModuleKey): CrmEntityType | null {
    const entry = (Object.entries(FORM_OF_ENTITY) as [CrmEntityType, CrmModuleKey][]).find(([e, m]) => m === module && e !== 'sub-opportunity');
    return entry ? entry[0] : null;
}

/** `ModuleSetting (form, 'submodules')`: the form's submodules in the admin's order, each with `shown`. */
export const SUBMODULES_SETTING = 'submodules';

/**
 * `ModuleSetting ('opportunities', 'subOpportunitySubmodules')`: the sub-opportunity record page's submodules (CRM-660),
 * read like `submodules` (backend SUB_OPPORTUNITY_SUBMODULES_SETTING_KEY).
 */
export const SUB_OPPORTUNITY_SUBMODULES_SETTING = 'subOpportunitySubmodules';

/** The module setting that holds a detail view's submodules (on its form, `FORM_OF_ENTITY`). */
export const submodulesSettingOf = (entityType: CrmEntityType): string =>
    entityType === 'sub-opportunity' ? SUB_OPPORTUNITY_SUBMODULES_SETTING : SUBMODULES_SETTING;

export interface SubmoduleSettingEntry {
    id: string;
    shown: boolean;
}

/**
 * A detail view's submodules (every one in the catalog that fits it, `submoduleFits`) in the order its form's
 * Submodules setting gives, each with `shown`. Submodules the setting doesn't name (no setting yet, or one added in a
 * later release) follow the named ones: the form's built-in ones shown, in the built-in order, then the others off.
 * Until an admin saves the tab the sidebar is the built-in one. Entries the setting still names for a submodule that
 * no longer exists or doesn't fit the view are skipped. A setting saved while History was the change log (it names
 * `history` but not `changes`) puts Changes where History was, with the same on / off.
 */
export function orderedSubmodules(entityType: CrmEntityType, configs?: FormConfigsPayload | null): Array<SubmoduleDef & { shown: boolean }> {
    const raw = configs?.moduleSettings?.[FORM_OF_ENTITY[entityType]]?.[submodulesSettingOf(entityType)];
    const saved = Array.isArray(raw)
        ? (raw as unknown[]).filter((e): e is SubmoduleSettingEntry => Boolean(e && typeof e === 'object' && typeof (e as SubmoduleSettingEntry).id === 'string'))
        : [];
    const byId = new Map(SUBMODULE_CATALOG.filter((d) => submoduleFits(entityType, d.id)).map((d) => [d.id, d]));
    const take = (id: string, shown: boolean) => {
        const def = byId.get(id);
        if (!def) return [];
        byId.delete(id);
        return [{ ...def, shown }];
    };
    const beforeChanges = !saved.some((e) => e.id === 'changes');
    const named = saved.flatMap((e) => {
        const shown = e.shown !== false;
        return e.id === 'history' && beforeChanges ? [...take('history', shown), ...take('changes', shown)] : take(e.id, shown);
    });
    const builtIn = BUILT_IN_SUBMODULES[entityType].flatMap((id) => take(id, true));
    return [...named, ...builtIn, ...[...byId.keys()].flatMap((id) => take(id, false))];
}

/** A detail view's built-in Submodules setting: its built-in submodules on, in order, then every other one that fits it off. */
export function builtInSubmodules(entityType: CrmEntityType): SubmoduleSettingEntry[] {
    const builtIn = BUILT_IN_SUBMODULES[entityType];
    return [
        ...builtIn.map((id) => ({ id, shown: true })),
        ...SUBMODULE_CATALOG.filter((d) => !builtIn.includes(d.id) && submoduleFits(entityType, d.id)).map(({ id }) => ({ id, shown: false })),
    ];
}

/**
 * The record's own lists that the browser still holds for the Related tab: its activities, its change log and how
 * many emails it has. Every other related module (contacts, opportunities, quotations, leads, organizations, member
 * organizations, customers, products, tickets, contracts) is matched on the server (`GET /api/related`, CRM-153),
 * so no whole table is downloaded.
 */
export interface RelatedRecordDatasets {
    /** The record's activities (organizations and contacts roll up). */
    activities?: Activity[];
    auditRevisions?: AuditRevisionItem[];
    /** Emails of the record's Email History: sent from the CRM plus, while email logging is on, logged from mailboxes. */
    emailCount?: number;
}

/**
 * The activities module key of each entity that has an Activities list (products have none). A sub-opportunity lists
 * its parent opportunity's (CRM-660, `listsRecordId`): an activity is never related to a sub-opportunity.
 */
const ACTIVITY_MODULE_OF: Partial<Record<CrmEntityType, ActivityRelatedModule>> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    'sub-opportunity': 'opportunities',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
};

export function normalizeRelatedModuleKey(moduleId: string): string {
    return moduleId.trim().toLowerCase().replace(/-/g, '_');
}

/**
 * The server module (`GET /api/related/:entityType/:id/:module`) behind a Related tab entry, or null when the tab is
 * filled in the browser (activities, email history, changes) or has no rows (documents).
 */
export function relatedServerModule(entityType: CrmEntityType | undefined, moduleId: string): RelatedModuleKey | null {
    if (!entityType) return null;
    const key = normalizeRelatedModuleKey(moduleId) as RelatedModuleKey;
    return RELATED_MODULES_OF[entityType].includes(key) ? key : null;
}

/**
 * First rows the record's related summary carries per module. The Related table's first page is the same size, so
 * it shows them at once while its own page loads (`RelatedRecordsTableView`).
 */
export const RELATED_FIRST_ROWS = 25;

/** The summary query options shared by the sidebar badges and the Related table (one cached request per record). */
export const relatedSummaryOptions = { rows: RELATED_FIRST_ROWS } as const;

/** A server row as the Related table shows it (tickets add the generic subject / status / priority / date keys). */
export function relatedRowForModule(moduleKey: string, row: RelatedRecordRow): RelatedRecordRow {
    if (moduleKey !== 'tickets') return row;
    const t = row as unknown as Ticket;
    return {
        ...row,
        subject: t.ticketSubject || t.problemReported,
        status: t.ticketStatus,
        priority: t.ticketPriority,
        // Today's `5/9/2026` (device clock) until the company formats are saved, then the company date on the
        // business clock.
        dateCreated: getDisplayFormats().customized ? fmtInstantDay(t.createdAt) : new Date(t.createdAt).toLocaleDateString('en-IN'),
        assignedTo: t.assignedTo,
    };
}

/** The change log of each entity that has a Changes submodule (a sub-opportunity has none, CRM-620). */
const AUDIT_ENTITY_MAP: Partial<Record<CrmEntityType, AuditEntityType>> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    product: 'products',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
    referral: 'referrals',
};

interface ExtractedEntityContext {
    recordId: string;
    title: string;
    contactName: string;
}

function extractEntityContext(
    entityType?: CrmEntityType,
    entityData?: unknown,
    parentEntityTitle = '',
    parentRecordId = ''
): ExtractedEntityContext {
    const obj =
        entityData && typeof entityData === 'object'
            ? (entityData as Record<string, unknown>)
            : {};

    const recordId = String(parentRecordId || obj.id || '').trim();
    const rawTitle = String(
        parentEntityTitle ||
            obj.organizationName ||
            obj.name ||
            obj.productName ||
            obj.quotationCode ||
            obj.opportunityCode ||
            ''
    ).trim();
    const isContact = entityType === 'contact' || ('isPrimaryContact' in obj && 'organizationId' in obj);
    const contactName = String(obj.contact || (isContact ? obj.name || rawTitle : ''))
        .trim()
        .toLowerCase();

    return { recordId, title: rawTitle, contactName };
}

/**
 * The record whose activities and emails a record's Activities and Email History show: its own, or a
 * sub-opportunity's parent opportunity (CRM-660, CRM-667).
 */
export function listsRecordId(entityType: CrmEntityType, entityData: unknown, recordId: string): string {
    if (entityType !== 'sub-opportunity') return recordId;
    const parentId = entityData && typeof entityData === 'object' ? (entityData as { opportunityId?: unknown }).opportunityId : undefined;
    return typeof parentId === 'string' ? parentId : '';
}

/** The record's id (the page's / drawer's id first, else the record's own). */
export function relatedRecordId(entityData?: unknown, parentRecordId = ''): string {
    return extractEntityContext(undefined, entityData, '', parentRecordId).recordId;
}

/**
 * Rows of a Related tab entry that the browser fills (activities, changes) from the record's own lists; [] for the
 * others (server modules go through `GET /api/related`, see `relatedServerModule`; Email History draws the record's
 * emails itself, see `EMAIL_HISTORY_OF`).
 */
export function resolveRelatedRecordsForModule(
    moduleId: string,
    parentEntityTitle: string,
    parentRecordId?: string,
    entityData?: unknown,
    entityType?: CrmEntityType,
    datasets: RelatedRecordDatasets = {}
): RelatedRecordRow[] {
    const moduleKey = normalizeRelatedModuleKey(moduleId);
    const ctx = extractEntityContext(entityType, entityData, parentEntityTitle, parentRecordId);

    switch (moduleKey) {
        case 'changes': {
            const revisions = datasets.auditRevisions ?? [];
            return revisions.map((rev, idx) => ({
                id: `rev-${ctx.recordId || 'rec'}-${idx}`,
                subject: rev.note ? `${rev.title} — ${rev.note}` : rev.title,
                status: rev.to || 'Recorded',
                contact: ctx.contactName || ctx.title || '-',
                dateModified: rev.time,
                dateCreated: rev.time,
                dueDate: '-',
                assignedTo: rev.author,
            }));
        }

        case 'activities':
            // Already the record's own list (useRecordActivities); rows keep the activity's keys for the table columns.
            return (datasets.activities ?? []).map((a) => ({ ...a }) as RelatedRecordRow);

        default:
            return [];
    }
}

/**
 * The record's own lists behind the Related tab entries the browser fills (activities, changes, the Email History
 * count). Pass `moduleId` to load only that entry's list (the Related table); leave it out to load them all (the
 * sidebar's badge counts).
 */
export function useRelatedDatasets(
    entityType: CrmEntityType,
    entityData?: unknown,
    enabled = true,
    moduleId?: string
): RelatedRecordDatasets {
    const active = Boolean(enabled && entityData);
    const recordId = useMemo(() => extractEntityContext(entityType, entityData).recordId, [entityType, entityData]);
    const moduleKey = moduleId ? normalizeRelatedModuleKey(moduleId) : undefined;
    const activityModule = ACTIVITY_MODULE_OF[entityType];
    const listsOf = listsRecordId(entityType, entityData, recordId);
    const needsActivities = active && Boolean(activityModule && listsOf) && (!moduleKey || moduleKey === 'activities');
    // Only a view with a Changes submodule loads its change log (a sub-opportunity has none, CRM-620).
    const auditEntity = submoduleFits(entityType, 'changes') ? AUDIT_ENTITY_MAP[entityType] : undefined;
    const needsAudit = active && Boolean(recordId && auditEntity) && (!moduleKey || moduleKey === 'changes');
    // Email History's count only: its panel reads the same cached lists.
    const emailSource = EMAIL_HISTORY_OF[entityType];
    const needsEmails = active && Boolean(listsOf) && (!moduleKey || moduleKey === 'history');
    const emailLoggingOn = useEmailLoggingOn();

    const { data: activities } = useRecordActivities(activityModule ?? 'leads', listsOf || undefined, { enabled: needsActivities });
    const { data: auditRevisions } = useEntityAuditLogs(auditEntity ?? 'leads', needsAudit ? recordId : undefined);
    const { data: sentEmails } = useSentRecordEmails(emailSource?.sent ?? 'leads', listsOf, needsEmails && Boolean(emailSource));
    const { data: loggedEmails } = useRecordEmails(emailSource?.logged ?? 'leads', listsOf, { enabled: needsEmails && Boolean(emailSource?.logged) && emailLoggingOn });
    const emailCount = (sentEmails?.length ?? 0) + (loggedEmails?.pages[0]?.total ?? 0);

    return useMemo(() => ({ activities, auditRevisions, emailCount }), [activities, auditRevisions, emailCount]);
}

/**
 * The Related tab entries of a record with their badge counts: server modules from the record's related summary
 * (`GET /api/related`, 0 until it loads or when the role can't view the module), the others from `datasets`.
 * Only the submodules the form's Submodules setting shows, in its order; a shown one is listed even at 0.
 */
export function getRelatedModulesForEntity(
    entityType: CrmEntityType,
    entityData?: unknown,
    onSelectModule?: (moduleId: string) => void,
    datasets: RelatedRecordDatasets = {},
    summary?: RelatedSummary,
    configs?: FormConfigsPayload | null
): RelatedModuleItem[] {
    const ctx = extractEntityContext(entityType, entityData);

    const countFor = (moduleId: string): number => {
        if (!entityData) return 0;
        const serverModule = relatedServerModule(entityType, moduleId);
        if (serverModule) return summary?.modules[serverModule]?.count ?? 0;
        if (moduleId === 'history') return datasets.emailCount ?? 0;
        return resolveRelatedRecordsForModule(
            moduleId,
            ctx.title,
            ctx.recordId,
            entityData,
            entityType,
            datasets
        ).length;
    };

    return orderedSubmodules(entityType, configs)
        .filter((item) => item.shown)
        .map(({ id, label, icon }) => ({
            id,
            label,
            icon,
            count: countFor(id),
            onClick: onSelectModule ? () => onSelectModule(id) : undefined,
        }));
}

/**
 * React hook wrapper around `getRelatedModulesForEntity`: the record's related summary (counts and first rows of
 * every server module, one request, refreshed on any CRM write) plus its activities, emails and changes, once `entityData`
 * is non-null; the form's Submodules setting decides which entries are listed.
 */
export function useRelatedModulesForEntity(
    entityType: CrmEntityType,
    entityData?: unknown,
    onSelectModule?: (moduleId: string) => void
): RelatedModuleItem[] {
    const configs = useFormConfigs();
    const datasets = useRelatedDatasets(entityType, entityData, Boolean(entityData));
    const recordId = relatedRecordId(entityData);
    const { data: summary } = useRelatedRecords(entityType, recordId, {
        ...relatedSummaryOptions,
        enabled: Boolean(entityData) && RELATED_MODULES_OF[entityType].length > 0,
    });
    // The previous record's summary stays cached while the next loads: never count it for this one.
    const current = summary && summary.entityType === entityType && summary.id === recordId ? summary : undefined;
    return useMemo(
        () => (entityData ? getRelatedModulesForEntity(entityType, entityData, onSelectModule, datasets, current, configs) : []),
        [entityType, entityData, onSelectModule, datasets, current, configs]
    );
}
