import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { CachedEntity } from '../../services/cache.service.js';
import type { AuditEntityType } from '../../services/auditCatalog.js';
import type { CrmModuleKey } from '../form-configs/formConfig.defaults.js';

/**
 * The CRM modules whose deleted records the recycle bin (DAT-06) lists: their table, the columns a row shows, and
 * whether records can be merged away (DAT-02: a merged-away record is deleted too but comes back only through the
 * merge's undo, so the bin never lists it).
 */

/** The Prisma calls the bin makes on a module table. */
export interface BinDelegate {
    findMany(args: { where: object; select: object; orderBy: object[]; take: number; skip?: number }): Promise<Record<string, unknown>[]>;
    count(args: { where: object }): Promise<number>;
    delete(args: { where: { id: string } }): Promise<unknown>;
}

type Db = Pick<TransactionClient, 'lead' | 'contact' | 'organization' | 'opportunity' | 'subOpportunity' | 'quotation' | 'product' | 'ticket' | 'contract' | 'developmentProject' | 'activity' | 'referral'>;

/** The CRM form modules, and sub-opportunities (CRM-693), which have no form of their own. */
export type BinModuleKey = CrmModuleKey | 'sub-opportunities';

export interface BinModule {
    key: BinModuleKey;
    entityType: AuditEntityType;
    /** Cache namespace dropped after a purge. */
    cache: CachedEntity;
    delegate(db: Db): BinDelegate;
    /** Record number column (none: activities, referrals). */
    code?: string;
    /** The record's name. */
    name: string;
    /** A second line (organization, company). */
    secondary?: string;
    /** Owner column. */
    owner?: string;
    /** Has `mergedIntoId` (leads, contacts, organizations). */
    mergeable: boolean;
}

const as = (delegate: unknown) => delegate as BinDelegate;

export const BIN_MODULES: readonly BinModule[] = [
    { key: 'leads', entityType: 'Lead', cache: 'leads', delegate: (db) => as(db.lead), code: 'leadCode', name: 'name', secondary: 'organizationName', owner: 'assignedTo', mergeable: true },
    { key: 'opportunities', entityType: 'Opportunity', cache: 'opportunities', delegate: (db) => as(db.opportunity), code: 'opportunityCode', name: 'organizationName', secondary: 'contact', owner: 'assignedTo', mergeable: false },
    { key: 'sub-opportunities', entityType: 'SubOpportunity', cache: 'opportunities', delegate: (db) => as(db.subOpportunity), code: 'subOpportunityCode', name: 'subOpportunityCode', secondary: 'invoiceNo', mergeable: false },
    { key: 'quotations', entityType: 'Quotation', cache: 'quotations', delegate: (db) => as(db.quotation), code: 'quotationCode', name: 'quotationCode', secondary: 'organizationName', owner: 'assignedTo', mergeable: false },
    { key: 'organizations', entityType: 'Organization', cache: 'organizations', delegate: (db) => as(db.organization), code: 'accountCode', name: 'organizationName', owner: 'assignedTo', mergeable: true },
    { key: 'contacts', entityType: 'Contact', cache: 'contacts', delegate: (db) => as(db.contact), code: 'contactCode', name: 'name', secondary: 'organizationName', owner: 'assignedTo', mergeable: true },
    { key: 'products', entityType: 'Product', cache: 'products', delegate: (db) => as(db.product), code: 'productCode', name: 'productName', mergeable: false },
    { key: 'tickets', entityType: 'Ticket', cache: 'tickets', delegate: (db) => as(db.ticket), code: 'ticketNumber', name: 'ticketSubject', secondary: 'organizationName', owner: 'assignedTo', mergeable: false },
    { key: 'contracts', entityType: 'Contract', cache: 'contracts', delegate: (db) => as(db.contract), code: 'contractNumber', name: 'contractTitle', secondary: 'organizationName', owner: 'assignedTo', mergeable: false },
    { key: 'development-projects', entityType: 'DevelopmentProject', cache: 'development-projects', delegate: (db) => as(db.developmentProject), code: 'projectNumber', name: 'organizationName', secondary: 'contact', owner: 'assignedTo', mergeable: false },
    { key: 'activities', entityType: 'Activity', cache: 'activities', delegate: (db) => as(db.activity), name: 'subject', secondary: 'organizationName', owner: 'assignedTo', mergeable: false },
    { key: 'referrals', entityType: 'Referral', cache: 'referrals', delegate: (db) => as(db.referral), name: 'name', secondary: 'companyName', owner: 'assignedTo', mergeable: false },
];

export const BIN_MODULE_KEYS = BIN_MODULES.map((m) => m.key) as [BinModuleKey, ...BinModuleKey[]];

export const binModule = (key: string): BinModule | undefined => BIN_MODULES.find((m) => m.key === key);

/** Rows in the bin: deleted, and not merged away. */
export const inBinWhere = (module: BinModule): Record<string, unknown> => ({ isDeleted: true, ...(module.mergeable ? { mergedIntoId: null } : {}) });

/** Columns a bin row reads. */
export function binSelect(module: BinModule): Record<string, true> {
    const cols = ['id', 'deletedAt', 'updatedBy', module.name, module.code, module.secondary, module.owner].filter((c): c is string => Boolean(c));
    return Object.fromEntries(cols.map((c) => [c, true]));
}

export const liveDb: Db = prisma;
