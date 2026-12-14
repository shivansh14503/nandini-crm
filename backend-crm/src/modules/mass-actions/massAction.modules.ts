import type { AuditEntityType } from '../../services/auditCatalog.js';
import type { CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import type { PermissionModule } from '../shared/accessControl.js';

/**
 * The modules a mass update (DAT-03) can change, with what the run needs to know about each. Documents are not here:
 * they are read-only (written by the opportunity), have no owner and no form configuration.
 */
export const MASS_MODULE_KEYS = [
    'leads',
    'contacts',
    'organizations',
    'opportunities',
    'quotations',
    'contracts',
    'tickets',
    'referrals',
    'activities',
    'products',
] as const satisfies readonly CrmModuleKey[];
export type MassModuleKey = (typeof MASS_MODULE_KEYS)[number];

export const MASS_ACTIONS = ['transfer', 'update', 'delete'] as const;
export type MassActionKind = (typeof MASS_ACTIONS)[number];
/** What a run does: an action above, or `undo` (CRM-469: puts back what another run changed; never started directly). */
export type MassRunAction = MassActionKind | 'undo';
export const UNDO_ACTION = 'undo' as const;

export interface MassModuleInfo {
    key: MassModuleKey;
    /** Role permission module (the same key for every mass module). */
    permission: PermissionModule;
    /** Audit entity type of its records. */
    entityType: AuditEntityType;
    singular: string;
    plural: string;
    /** DTO key of the record number shown next to its name (null: the module has none). */
    codeKey: string | null;
    /** False: no Assigned To (products), so "Change owner" isn't offered. */
    hasOwner: boolean;
    /** The module's API path, which the page refreshes when a run ends (`notifyCrmUpdate`). */
    endpoint: string;
}

const info = (
    key: MassModuleKey,
    permission: PermissionModule,
    entityType: AuditEntityType,
    singular: string,
    plural: string,
    codeKey: string | null,
    hasOwner = true,
): MassModuleInfo => ({ key, permission, entityType, singular, plural, codeKey, hasOwner, endpoint: `/api/${key}` });

export const MASS_MODULES: Readonly<Record<MassModuleKey, MassModuleInfo>> = {
    leads: info('leads', 'leads', 'Lead', 'lead', 'leads', 'leadCode'),
    contacts: info('contacts', 'contacts', 'Contact', 'contact', 'contacts', 'contactCode'),
    organizations: info('organizations', 'organizations', 'Organization', 'organization', 'organizations', 'accountCode'),
    opportunities: info('opportunities', 'opportunities', 'Opportunity', 'opportunity', 'opportunities', 'opportunityCode'),
    quotations: info('quotations', 'quotations', 'Quotation', 'quotation', 'quotations', 'quotationCode'),
    contracts: info('contracts', 'contracts', 'Contract', 'contract', 'contracts', 'contractNumber'),
    tickets: info('tickets', 'tickets', 'Ticket', 'ticket', 'tickets', 'ticketNumber'),
    referrals: info('referrals', 'referrals', 'Referral', 'referral', 'referrals', null),
    activities: info('activities', 'activities', 'Activity', 'activity', 'activities', null),
    products: info('products', 'products', 'Product', 'product', 'products', 'productCode', false),
};

/** `128 leads`, `1 opportunity`. */
export function countOf(module: MassModuleInfo, n: number): string {
    return `${n.toLocaleString('en-IN')} ${n === 1 ? module.singular : module.plural}`;
}
