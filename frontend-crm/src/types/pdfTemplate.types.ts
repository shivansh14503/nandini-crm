import type { PdfDocument, RecordBlockType, RecordFieldDefaults, SavedItemContent } from '@/lib/pdf-document';

/** Mirrors backend-crm/src/modules/pdf (pdf.types.ts, pdfTemplate.mapper.ts, pdfSavedItem.service.ts). */

export const PDF_MODULES = ['QUOTATION', 'CONTRACT', 'OPPORTUNITY', 'LEAD', 'ORGANIZATION', 'CONTACT', 'TICKET', 'DEVELOPMENT_PROJECT'] as const;
export type PdfModule = (typeof PDF_MODULES)[number];

/**
 * What a PDF is printed of: a module's own records, or sub-opportunities, which print with the opportunity templates
 * (CRM-474) through their own endpoint and print page.
 */
export type PdfRecordKind = PdfModule | 'SUB_OPPORTUNITY';

export const PDF_MODULE_LABELS: Record<PdfModule, string> = {
    QUOTATION: 'Quotation',
    CONTRACT: 'Contract',
    OPPORTUNITY: 'Opportunity',
    LEAD: 'Lead',
    ORGANIZATION: 'Organization',
    CONTACT: 'Contact',
    TICKET: 'Ticket',
    DEVELOPMENT_PROJECT: 'Development Project',
};

export const PAGE_SIZES = ['A4', 'Letter', 'Legal'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export const ORIENTATIONS = ['portrait', 'landscape'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

export type PdfFieldGroup =
    | 'Company'
    | 'Company Bank'
    | 'Customer'
    | 'Billing Address'
    | 'Shipping Address'
    | 'Quotation'
    | 'Sales Person'
    | 'Contract'
    | 'Contract Manager'
    | 'Opportunity'
    | 'Lead'
    | 'Organization'
    | 'Tax & Bank'
    | 'Contact'
    | 'Ticket'
    | 'Development Project'
    | 'Assigned To'
    | 'Developer'
    | 'Totals'
    | 'Terms'
    | 'Custom Fields';

export type PdfFieldType = 'text' | 'date' | 'currency' | 'number' | 'multiline' | 'boolean' | 'image';

/** The sample records a template can be previewed with (CRM-421); the server builds them. */
export const PDF_SAMPLES = [
    { key: 'standard', label: 'Standard sample' },
    { key: 'long', label: 'Long (40 lines, several pages)' },
    { key: 'foreign', label: 'Foreign currency (USD, no GST)' },
    { key: 'noBank', label: 'No bank or company details' },
    { key: 'sparse', label: 'Almost empty' },
] as const;
export type PdfSampleKey = (typeof PDF_SAMPLES)[number]['key'];

/**
 * The samples a module's templates can be previewed with. Only a quotation has a currency; an opportunity's long sample
 * is 40 product lines, every other module's is a long description (CRM-433, CRM-442).
 */
export function pdfSamplesFor(module: PdfModule): readonly { key: PdfSampleKey; label: string }[] {
    if (module === 'QUOTATION') return PDF_SAMPLES;
    const samples = PDF_SAMPLES.filter((s) => s.key !== 'foreign');
    if (module === 'OPPORTUNITY') return samples;
    return samples.map((s) => (s.key === 'long' ? { ...s, label: 'Long (description over several pages)' } : s));
}

export interface PdfFieldDefinition {
    key: string;
    path: string;
    label: string;
    group: PdfFieldGroup;
    type: PdfFieldType;
    defaultVisible: boolean;
}

/** Where a line-item column is listed in the builder's Add column picker. */
export type LineItemColumnGroup = 'Line item' | 'Product' | 'GST';

export interface LineItemColumnDefinition {
    /** The line item's value (`hsnCode`), or `productCustom.<fieldKey>` for a custom field of the line's product. */
    key: string;
    label: string;
    group: LineItemColumnGroup;
    defaultVisible: boolean;
    align: 'left' | 'right' | 'center';
    widthPct?: number;
    /** False: only added from the Add column picker, not part of a new Line items block. Missing = part of it. */
    inNewTables?: boolean;
}

/** A field of a list's items: what a Table block's repeating row prints (`key` as the table stores it). */
export interface PdfListFieldDefinition {
    key: string;
    label: string;
    /** `number` and `currency` fields can be added up in a table's footer. */
    type: Extract<PdfFieldType, 'text' | 'multiline' | 'number' | 'currency'>;
}

/** A list of the record a Table block's row can repeat over (Jira CRM-371). */
export interface PdfListDefinition {
    /** Context path of the list (`lineItems`, `company.bankAccounts`); a table's repeating row stores it. */
    key: string;
    label: string;
    fields: PdfListFieldDefinition[];
}

export interface PdfFieldRegistry {
    module: PdfModule;
    fields: PdfFieldDefinition[];
    lineItemColumns: LineItemColumnDefinition[];
    lists: PdfListDefinition[];
    /** The blocks of a record's own data the module offers (a quotation's items, totals, terms; none for contracts). */
    recordBlocks: RecordBlockType[];
    /** The fields new Field, Details list and QR / barcode blocks start with (CRM-433); omitted = a quotation's. */
    recordFields?: RecordFieldDefaults;
    /** Whose signature a Signature block's "record owner" option prints ("Sales person", "Contract manager"). */
    ownerLabel: string;
}

/** The text and tooltip of one module's Print / PDF button (CRM-451). Mirrors backend `pdf/printButtons.setting.ts`. */
export interface PrintButtonText {
    label: string;
    tooltip: string;
}

/** Company setting `pdf.printButtons` (Admin › PDF Templates › Print buttons; read by every user from /print-buttons). */
export type PrintButtonSettings = Record<PdfModule, PrintButtonText>;
export const PRINT_BUTTONS_SETTING_KEY = 'pdf.printButtons';
export const PRINT_BUTTON_LABEL_MAX = 40;
export const PRINT_BUTTON_TOOLTIP_MAX = 150;
export const DEFAULT_PRINT_BUTTON_LABEL = 'Print / PDF';

export interface PdfTemplateListItem {
    id: string;
    name: string;
    module: PdfModule;
    description: string;
    isSystem: boolean;
    isActive: boolean;
    pageSize: PageSize;
    orientation: Orientation;
    version: number;
    /** The version that prints (Draft and Publish, CRM-366). */
    publishedVersionNo: number;
    /** Unpublished changes are saved: the builder opens them, PDFs still print the published version. */
    hasDraft: boolean;
    draftSavedBy: string;
    draftSavedAt: string | null;
    createdBy: string;
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
}

export interface PdfTemplate extends PdfTemplateListItem {
    /** The published document: what prints. */
    document: PdfDocument;
    /** Unpublished changes (what the builder edits), or null. */
    draft: PdfDocument | null;
}

export interface PdfTemplateCreateInput {
    name: string;
    module: PdfModule;
    description: string;
    isActive: boolean;
    document: PdfDocument;
}

/** `document` is saved as the draft; the other fields apply at once. */
export type PdfTemplateUpdateInput = Partial<Omit<PdfTemplateCreateInput, 'module'>> & { version: number };

/** Publishes `document` (the builder's, unsaved changes included) or else the saved draft as the next version. */
export interface PdfTemplatePublishInput {
    version: number;
    document?: PdfDocument;
    note?: string;
}

/** A published version of a template (CRM-367); mirrors PdfTemplateVersionItemDto. */
export interface PdfTemplateVersionItem {
    versionNo: number;
    schemaVersion: number;
    note: string;
    createdBy: string;
    createdAt: string;
    /** The version PDFs print now. */
    isPublished: boolean;
}

export interface PdfTemplateVersionDetail extends PdfTemplateVersionItem {
    document: PdfDocument;
}

/** An exported template file (CRM-429): the design and the uploaded images it uses, base64. */
export interface PdfTemplateFile {
    format: string;
    formatVersion: number;
    exportedAt: string;
    template: { name: string; module: PdfModule; description: string };
    document: PdfDocument;
    images: { key: string; fileName: string; mimeType: string; data: string }[];
}

/** Which design an export carries: what prints, or the saved unpublished changes. */
export type PdfTemplateExportWhich = 'published' | 'draft';

/** GET /api/pdf-templates/starters (CRM-432): a ready-made design of the New template gallery. */
export interface PdfTemplateStarter {
    key: string;
    module: PdfModule;
    name: string;
    description: string;
    document: PdfDocument;
}

/** Where a new template starts: blank, a copy of a (system) template, or a gallery starter. */
export type NewTemplateSource = { kind: 'blank' } | { kind: 'template'; id: string } | { kind: 'starter'; key: string };

/** POST /api/pdf-templates/import: the new (inactive) template and what happened to the file's images. */
export interface PdfTemplateImportResult {
    template: PdfTemplate;
    imagesAdded: number;
    imagesReused: number;
    /** Images the design uses that neither the file nor this CRM has: they print nothing. */
    imagesMissing: string[];
}

export type PdfDisposition = 'inline' | 'attachment';

export interface PdfAsset {
    key: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    url: string;
    createdAt: string;
}

export interface PdfBlobResult {
    blob: Blob;
    fileName: string;
}

export interface PdfSavedItem {
    id: string;
    module: PdfModule;
    name: string;
    kind: 'section' | 'block';
    content: SavedItemContent;
    /** Copies placed in templates stay linked to it (CRM-431). */
    synced: boolean;
    /** Bumped by every update of a synced item. */
    revision: number;
    createdBy: string;
    createdAt: string;
    updatedBy: string;
    updatedAt: string | null;
}

/** PUT /api/pdf-saved-items/:id/sync: the item now and the other templates that took the update. */
export interface PdfSavedItemSyncResult {
    item: PdfSavedItem;
    templates: { id: string; name: string }[];
}

/** The record (or sample) context the builder canvas renders with (PdfContext on the server). */
export type PdfRenderContext = Record<string, unknown>;
