import React, { useMemo } from 'react';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import type { RelatedModuleItem } from '@/components/common/Drawer/RelatedModulesSidebar';
import type { AuditRevisionItem } from '@/components/common/Drawer/types';
import { useEntityAuditLogs, type AuditEntityType } from '@/hooks/queries';
import { useRecordActivities } from '@/hooks/queries/useActivities';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useRelatedRecords } from '@/hooks/queries/useRelatedRecords';
import { RELATED_MODULES_OF, type RelatedModuleKey, type RelatedSummary } from '@/services/related.service';
import type { Activity, ActivityRelatedModule } from '@/types/activity.types';
import type { CrmModuleKey, FormConfigsPayload } from '@/types/formConfig.types';
import type { Ticket } from '@/types/ticket.types';
import { fmtInstantDay, getDisplayFormats } from '@/utils/formats';

export type CrmEntityType =
    | 'organization'
    | 'contact'
    | 'lead'
    | 'opportunity'
    | 'product'
    | 'quotation'
    | 'ticket'
    | 'contract';

export type RelatedRecordRow = Record<string, unknown>;

/** A submodule of a detail view's sidebar (Form Builder › Submodules lists the same ones). */
export interface SubmoduleDef {
    /** The sidebar's id, also the key stored in the form's Submodules setting (backend submodules.setting.ts). */
    id: string;
    label: string;
    icon: React.ReactNode;
}

/** Each detail view's submodules in the built-in order (backend SUBMODULES_OF lists the same ids). */
export const SUBMODULES_OF: Record<CrmEntityType, readonly SubmoduleDef[]> = {
    organization: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'tickets', label: 'Tickets', icon: <ConfirmationNumberOutlinedIcon /> },
        { id: 'contacts', label: 'Contacts', icon: <PeopleOutlinedIcon /> },
        { id: 'contracts', label: 'Contracts', icon: <HistoryEduOutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
        { id: 'leads', label: 'Leads', icon: <PersonAddAlt1OutlinedIcon /> },
        { id: 'partner-contacts', label: 'Partner Contacts', icon: <GroupsOutlinedIcon /> },
        { id: 'opportunities', label: 'Opportunities', icon: <TrendingUpOutlinedIcon /> },
        { id: 'member-organizations', label: 'Member Organizations', icon: <AccountTreeOutlinedIcon /> },
        { id: 'documents', label: 'Documents', icon: <FolderOutlinedIcon /> },
        { id: 'products', label: 'Products', icon: <Inventory2OutlinedIcon /> },
        { id: 'quotations', label: 'Quotations', icon: <RequestQuoteOutlinedIcon /> },
        { id: 'partner-company', label: 'Partner Company', icon: <HandshakeOutlinedIcon /> },
        { id: 'security-groups', label: 'Security Groups', icon: <AdminPanelSettingsOutlinedIcon /> },
    ],
    contact: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'tickets', label: 'Tickets', icon: <ConfirmationNumberOutlinedIcon /> },
        { id: 'contracts', label: 'Contracts', icon: <HistoryEduOutlinedIcon /> },
        { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
        { id: 'opportunities', label: 'Opportunities', icon: <TrendingUpOutlinedIcon /> },
        { id: 'quotations', label: 'Quotations', icon: <RequestQuoteOutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
    ],
    lead: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'notes', label: 'Notes', icon: <StickyNote2OutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
        { id: 'conversion-audit', label: 'Conversion Audit', icon: <SwapHorizOutlinedIcon /> },
    ],
    opportunity: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'quotes', label: 'Quotes', icon: <RequestQuoteOutlinedIcon /> },
        { id: 'contracts', label: 'Contracts', icon: <HistoryEduOutlinedIcon /> },
        { id: 'contacts', label: 'Contacts', icon: <PeopleOutlinedIcon /> },
        { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
        { id: 'products', label: 'Products/Line Items', icon: <Inventory2OutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
    ],
    quotation: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'line-items', label: 'Line Items', icon: <Inventory2OutlinedIcon /> },
        { id: 'opportunities', label: 'Opportunities', icon: <TrendingUpOutlinedIcon /> },
        { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
        { id: 'contacts', label: 'Contacts', icon: <PeopleOutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
    ],
    ticket: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
        { id: 'contacts', label: 'Contacts', icon: <PeopleOutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
    ],
    contract: [
        { id: 'activities', label: 'Activities', icon: <AssignmentOutlinedIcon /> },
        { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
        { id: 'contacts', label: 'Contacts', icon: <PeopleOutlinedIcon /> },
        { id: 'opportunities', label: 'Opportunities', icon: <TrendingUpOutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
    ],
    product: [
        { id: 'quotations', label: 'Quotations', icon: <RequestQuoteOutlinedIcon /> },
        { id: 'opportunities', label: 'Opportunities', icon: <TrendingUpOutlinedIcon /> },
        { id: 'organizations', label: 'Organizations', icon: <ApartmentOutlinedIcon /> },
        { id: 'documents', label: 'Documents', icon: <FolderOutlinedIcon /> },
        { id: 'history', label: 'History', icon: <HistoryOutlinedIcon /> },
    ],
};

/** The Form Builder form of each detail view. */
export const FORM_OF_ENTITY: Record<CrmEntityType, CrmModuleKey> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    product: 'products',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
};

/** The detail view of a Form Builder form, or null when the form has none (no Submodules tab). */
export function entityOfForm(module: CrmModuleKey): CrmEntityType | null {
    const entry = (Object.entries(FORM_OF_ENTITY) as [CrmEntityType, CrmModuleKey][]).find(([, m]) => m === module);
    return entry ? entry[0] : null;
}

/** `ModuleSetting (form, 'submodules')`: the form's submodules in the admin's order, each with `shown`. */
export const SUBMODULES_SETTING = 'submodules';

export interface SubmoduleSettingEntry {
    id: string;
    shown: boolean;
}

/**
 * A detail view's submodules in the order its form's Submodules setting gives, each with `shown`. Submodules the
 * setting doesn't name (no setting yet, or one added in a later release) are shown, after the named ones, in the
 * built-in order: until an admin saves the tab the sidebar is the built-in one.
 */
export function orderedSubmodules(entityType: CrmEntityType, configs?: FormConfigsPayload | null): Array<SubmoduleDef & { shown: boolean }> {
    const defs = SUBMODULES_OF[entityType];
    const raw = configs?.moduleSettings?.[FORM_OF_ENTITY[entityType]]?.[SUBMODULES_SETTING];
    const saved = Array.isArray(raw)
        ? (raw as unknown[]).filter((e): e is SubmoduleSettingEntry => Boolean(e && typeof e === 'object' && typeof (e as SubmoduleSettingEntry).id === 'string'))
        : [];
    const byId = new Map(defs.map((d) => [d.id, d]));
    const named = saved.flatMap((e) => {
        const def = byId.get(e.id);
        if (!def) return [];
        byId.delete(e.id);
        return [{ ...def, shown: e.shown !== false }];
    });
    return [...named, ...[...byId.values()].map((def) => ({ ...def, shown: true }))];
}

/**
 * The record's own lists that the browser still holds for the Related tab: its activities and its audit history.
 * Every other related module (contacts, opportunities, quotations, leads, organizations, products / line items,
 * tickets, contracts) is matched on the server (`GET /api/related`, CRM-153), so no whole table is downloaded.
 */
export interface RelatedRecordDatasets {
    /** The record's activities (organizations and contacts roll up, as their Activities tab does). */
    activities?: Activity[];
    auditRevisions?: AuditRevisionItem[];
}

/** The activities module key of each entity that has an Activities list (products have none). */
const ACTIVITY_MODULE_OF: Partial<Record<CrmEntityType, ActivityRelatedModule>> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
};

export function normalizeRelatedModuleKey(moduleId: string): string {
    const normalized = moduleId.trim().toLowerCase().replace(/-/g, '_');
    if (normalized === 'quotes') return 'quotations';
    if (normalized === 'line_items') return 'products';
    return normalized;
}

/**
 * The server module (`GET /api/related/:entityType/:id/:module`) behind a Related tab entry, or null when the tab is
 * filled in the browser (activities, history) or has no rows (documents, partner contacts…).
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

const AUDIT_ENTITY_MAP: Record<CrmEntityType, AuditEntityType> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    product: 'products',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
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

/** The record's id (the page's / drawer's id first, else the record's own). */
export function relatedRecordId(entityData?: unknown, parentRecordId = ''): string {
    return extractEntityContext(undefined, entityData, '', parentRecordId).recordId;
}

/**
 * Rows of a Related tab entry that the browser fills (activities, history, conversion audit) from the record's own
 * lists; [] for the others (server modules go through `GET /api/related`, see `relatedServerModule`).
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
        case 'history':
        case 'conversion_audit': {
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
 * The record's own lists behind the Related tab entries the browser fills (activities, history). Pass `moduleId` to
 * load only that entry's list (the Related table); leave it out to load both (the sidebar's badge counts).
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
    const needsActivities = active && Boolean(activityModule && recordId) && (!moduleKey || moduleKey === 'activities');
    const needsAudit = active && Boolean(recordId) && (!moduleKey || moduleKey === 'history' || moduleKey === 'conversion_audit');

    const { data: activities } = useRecordActivities(activityModule ?? 'leads', recordId || undefined, { enabled: needsActivities });
    const { data: auditRevisions } = useEntityAuditLogs(AUDIT_ENTITY_MAP[entityType], needsAudit ? recordId : undefined);

    return useMemo(() => ({ activities, auditRevisions }), [activities, auditRevisions]);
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
 * every server module, one request, refreshed on any CRM write) plus its activities and history, once `entityData`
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
