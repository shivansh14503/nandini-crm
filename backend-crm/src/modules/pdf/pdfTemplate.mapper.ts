import { createHash } from 'node:crypto';
import type { PdfTemplate, PdfTemplateVersion } from '../../generated/prisma/client.js';
import { text, toIso } from '../../utils/mappers.js';
import { blocksIn, documentSchema, type PdfDocument } from './document/index.js';
import type { Orientation, PageSize, PdfModule } from './pdf.types.js';
import { ORIENTATIONS, PAGE_SIZES, PDF_MODULES } from './pdf.types.js';

/** `PdfTemplateListItem` in frontend-crm/src/types/pdfTemplate.types.ts (no document). */
export interface PdfTemplateListItemDto {
    id: string;
    name: string;
    module: PdfModule;
    description: string;
    isSystem: boolean;
    isDefault: boolean;
    isActive: boolean;
    pageSize: PageSize;
    orientation: Orientation;
    version: number;
    /** The version that prints (PdfTemplateVersion.versionNo, CRM-366). */
    publishedVersionNo: number;
    /** Unpublished changes are saved (the builder opens them; PDFs still print the published version). */
    hasDraft: boolean;
    draftSavedBy: string;
    /** ISO time of the last draft save; null without a draft. */
    draftSavedAt: string | null;
    createdBy: string;
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
}

/** `PdfTemplate` in frontend-crm/src/types/pdfTemplate.types.ts. */
export interface PdfTemplateDto extends PdfTemplateListItemDto {
    /** The published document: what prints. */
    document: PdfDocument;
    /** Unpublished changes (what the builder edits), or null. */
    draft: PdfDocument | null;
}

/** `PdfTemplateVersionItem` in frontend-crm/src/types/pdfTemplate.types.ts (CRM-367). */
export interface PdfTemplateVersionItemDto {
    versionNo: number;
    schemaVersion: number;
    note: string;
    createdBy: string;
    createdAt: string;
    /** The version PDFs print now. */
    isPublished: boolean;
}

/** `PdfTemplateVersionDetail`: the version's document, upgraded to the current model when read. */
export interface PdfTemplateVersionDto extends PdfTemplateVersionItemDto {
    document: PdfDocument;
}

/** An exported template file (CRM-429): `TemplateFile` in pdfTemplate.validator.ts, plus when it was made. */
export interface PdfTemplateFileDto {
    format: string;
    formatVersion: number;
    exportedAt: string;
    template: { name: string; module: PdfModule; description: string };
    document: PdfDocument;
    /** The uploaded images the design uses, base64. */
    images: { key: string; fileName: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string }[];
}

/** GET /:id/export: the file and the name to save it as. */
export interface PdfTemplateFileExportDto {
    fileName: string;
    file: PdfTemplateFileDto;
}

/** GET /starters (CRM-432): a ready-made design the New template gallery offers; the builder opens a copy of it. */
export interface PdfTemplateStarterDto {
    key: string;
    module: PdfModule;
    name: string;
    description: string;
    document: PdfDocument;
}

/** POST /import: the new (inactive) template and what happened to the file's images. */
export interface PdfTemplateImportDto {
    template: PdfTemplateDto;
    imagesAdded: number;
    /** Pictures this CRM already had under the same key. */
    imagesReused: number;
    /** Keys the design uses that neither the file nor this CRM has (they print nothing). */
    imagesMissing: string[];
}

export function toPdfTemplateVersionItem(row: Omit<PdfTemplateVersion, 'documentJson'>, publishedVersionNo: number): PdfTemplateVersionItemDto {
    return {
        versionNo: row.versionNo,
        schemaVersion: row.schemaVersion,
        note: text(row.note),
        createdBy: row.createdBy,
        createdAt: toIso(row.createdAt),
        isPublished: row.versionNo === publishedVersionNo,
    };
}

const oneOf = <T extends string>(values: readonly T[], value: string, fallback: T): T => ((values as readonly string[]).includes(value) ? (value as T) : fallback);

export const toModule = (value: string): PdfModule => oneOf(PDF_MODULES, value, 'QUOTATION');

/** The stored document, or null when it is missing / not a valid document (e.g. a row awaiting the seed). */
export function parseStoredDocument(json: string | null | undefined): PdfDocument | null {
    if (!json) return null;
    try {
        const parsed = documentSchema.safeParse(JSON.parse(json));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

export function toPdfTemplateListItem(row: PdfTemplate): PdfTemplateListItemDto {
    return {
        id: row.id,
        name: row.name,
        module: toModule(row.module),
        description: text(row.description),
        isSystem: row.isSystem,
        isDefault: row.isDefault,
        isActive: row.isActive,
        pageSize: oneOf(PAGE_SIZES, row.pageSize, 'A4'),
        orientation: oneOf(ORIENTATIONS, row.orientation, 'portrait'),
        version: row.version,
        publishedVersionNo: row.publishedVersionNo,
        hasDraft: row.draftJson !== null,
        draftSavedBy: text(row.draftSavedBy),
        draftSavedAt: row.draftJson !== null && row.draftSavedAt ? toIso(row.draftSavedAt) : null,
        createdBy: row.createdBy,
        updatedBy: text(row.updatedBy),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
    };
}

/** A draft that no longer reads as a document (should never happen) is dropped: the builder opens the published one. */
export function toPdfTemplateDto(row: PdfTemplate, document: PdfDocument): PdfTemplateDto {
    return { ...toPdfTemplateListItem(row), document, draft: parseStoredDocument(row.draftJson) };
}

/** The document is audited as a short digest plus its shape, so audit rows stay small but changes stay visible. */
export function documentSummary(json: string): string {
    const doc = parseStoredDocument(json);
    const digest = `sha256:${createHash('sha256').update(json).digest('hex').slice(0, 12)}`;
    if (!doc) return digest;
    const blocks = (band: 'header' | 'body' | 'footer') => doc[band].reduce((n, s) => n + blocksIn(s.columns).length, 0);
    const m = doc.page.margins;
    return `${digest} · ${doc.body.length} sections / ${blocks('body')} blocks (header ${blocks('header')}, footer ${blocks('footer')}) · margins ${m.top}/${m.right}/${m.bottom}/${m.left} mm`;
}

/** Flat snapshot used for audit diffs. */
export function toAuditSnapshot(row: PdfTemplate): Record<string, unknown> {
    return {
        name: row.name,
        module: row.module,
        description: text(row.description),
        isActive: row.isActive,
        isDefault: row.isDefault,
        pageSize: row.pageSize,
        orientation: row.orientation,
        document: documentSummary(row.documentJson),
        draft: row.draftJson === null ? null : documentSummary(row.draftJson),
        publishedVersionNo: row.publishedVersionNo,
        version: row.version,
        isDeleted: row.isDeleted,
    };
}
