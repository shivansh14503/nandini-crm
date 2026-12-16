import type { AuditEntityType } from '../../../services/audit.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { FileNameDocument, FileNameValues } from '../../document-series/file-names/fileNames.js';
import type { DisplayFormats } from '../../company-formats/core/displayFormats.js';
import type { CustomFieldMeta } from '../fieldRegistry.js';
import type { IssuerBranding } from '../document/branding.js';
import type { Theme } from '../document/schema.js';
import type { PdfContext, PdfFieldRegistry, PdfSampleKey } from '../pdf.types.js';

/** What every module's context builder receives (resolved by pdfRender.service). */
export interface ContextBuildInput {
    registry: PdfFieldRegistry;
    /** The template theme (company details, logo key). */
    theme: Theme;
    /** data: URI of the theme logo ('' when none). */
    logoDataUri: string;
    customFields: CustomFieldMeta[];
    /** Custom fields of the line items' products (`productCustom.<fieldKey>` columns). */
    productCustomFields: CustomFieldMeta[];
    generatedBy: string;
    timeZone: string;
    /** Company display formats (Admin › Company formats) every date, amount and number is written in. */
    formats: DisplayFormats;
}

/** The access a PDF read asks on the record: `edit` to print it (CRM-489), `view` for the builder's preview. */
export type PdfRecordAccess = 'view' | 'edit';

/** The full name of a record's owner for its file name (the username when the user is gone). */
export const ownerName = (username: string | null | undefined, user: { fullName: string | null } | null | undefined): string => user?.fullName || username || '';

/** Cheap per-record facts used for the cache key and file name before the full context is built. */
export interface RecordMeta {
    id: string;
    /** When the record, or anything else its PDF prints (its line items' products), last changed. */
    updatedAt: Date;
    /**
     * The record's values for its file name (number, customer, owner…; Admin › Document Series › File names, CRM-572).
     * pdfRender.service adds the template, date and financial year and builds the name with the admin's pattern.
     */
    fileName: FileNameValues;
    /** Human label for logs / the print toolbar. */
    title: string;
    /**
     * Templates to print with when the caller picks none (a quotation's issuing company's, CRM-359): the first active
     * one by name. Empty / none active = the module's first active template by name (no default template, CRM-451).
     */
    preferredTemplateIds?: readonly string[];
    /** Logo, seal and brand colour of the company the record is issued from, when it has any (CRM-417). */
    branding?: IssuerBranding;
    /** The signature of the record's sales person (My Profile, CRM-428), for the PDF cache key. */
    signatureAssetKey?: string;
}

export interface PdfModuleAdapter {
    /** Audit entity the PDF_GENERATED event is recorded on (shows in the record's Changes timeline). */
    auditEntityType: AuditEntityType;
    /** Which File names pattern its files are saved under. */
    fileNameDocument: FileNameDocument;
    /**
     * 404 when the record is missing or soft-deleted; 403 when `user` may not `access` it (row-level access). Printing a
     * record asks `edit` (CRM-489: a record the user can only view isn't printed or emailed); the template builder's
     * preview with a real record asks `view`.
     */
    loadRecordMeta(recordId: string, user: AuthUser, access?: PdfRecordAccess): Promise<RecordMeta>;
    buildContext(recordId: string, input: ContextBuildInput): Promise<PdfContext>;
    buildSampleContext(input: ContextBuildInput, sample?: PdfSampleKey): PdfContext;
}
