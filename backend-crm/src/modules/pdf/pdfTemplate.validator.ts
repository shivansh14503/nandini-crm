import { z } from 'zod';
import { booleanQuery } from '../../validators/common.js';
import { documentSchema, savedItemContentSchema } from './document/index.js';
import { PDF_MODULES, PDF_SAMPLE_KEYS } from './pdf.types.js';

/** Zod schemas for /api/pdf-templates, /api/pdf-saved-items, /api/pdf-assets and /api/quotations/:id/pdf. */

export const pdfModuleSchema = z.enum(PDF_MODULES, { error: `module must be one of: ${PDF_MODULES.join(', ')}.` });

const name = z
    .string({ error: 'Name is required.' })
    .trim()
    .min(1, { message: 'Name is required.' })
    .max(120, { message: 'Name cannot exceed 120 characters.' });

const description = z.preprocess(
    (value) => (value === null ? '' : value),
    z.string().trim().optional(), // long text: no character limit (NVARCHAR(MAX))
);

export const templateCreateSchema = z.object({
    name,
    module: pdfModuleSchema,
    description,
    isActive: z.boolean().default(true),
    isDefault: z.boolean().default(false),
    document: documentSchema,
});
export type TemplateCreateInput = z.infer<typeof templateCreateSchema>;

const versionToken = z.number({ error: 'version is required (reload the template and try again).' }).int().min(1);

export const templateUpdateSchema = z.object({
    version: versionToken,
    name: name.optional(),
    description,
    isActive: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    /** Saved as the draft (CRM-366; printed only after POST /:id/publish). The other fields apply at once. */
    document: documentSchema.optional(),
});
export type TemplateUpdateInput = z.infer<typeof templateUpdateSchema>;

/**
 * Publish (CRM-366): the builder's current document when sent (unsaved changes included), else the saved draft.
 * `note` says what changed (long text, no limit).
 */
export const publishBodySchema = z.object({
    version: versionToken,
    document: documentSchema.optional(),
    note: z.preprocess((value) => (value === null ? '' : value), z.string().trim().optional()),
});
export type PublishBody = z.infer<typeof publishBodySchema>;

export const discardDraftBodySchema = z.object({ version: versionToken });

/** `/:id/versions/:versionNo` (CRM-367). */
export const versionParamsSchema = z.object({
    id: z.string().trim().min(1).max(50),
    versionNo: z.coerce.number({ error: 'Invalid version number.' }).int().min(1, { message: 'Invalid version number.' }),
});

/** Restore a version into the draft, or (`publish`) publish it straight away as the next version. */
export const restoreBodySchema = z.object({ version: versionToken, publish: z.boolean().default(false) });

const sampleKeySchema = z.preprocess((value) => (value === '' || value === null ? undefined : value), z.enum(PDF_SAMPLE_KEYS).optional());

export const previewBodySchema = z.object({
    module: pdfModuleSchema,
    document: documentSchema,
    recordId: z.preprocess((value) => (value === '' || value === null ? undefined : value), z.string().trim().min(1).max(50).optional()),
    /** Which sample record to print when no record is picked. */
    sample: sampleKeySchema,
});
export type PreviewBody = z.infer<typeof previewBodySchema>;

export const contextQuerySchema = z.object({
    module: pdfModuleSchema.default('QUOTATION'),
    recordId: z.preprocess((value) => (value === '' ? undefined : value), z.string().trim().min(1).max(50).optional()),
    sample: sampleKeySchema,
});

export const savedItemCreateSchema = z.object({
    module: pdfModuleSchema,
    name,
    content: savedItemContentSchema,
    /** Synced (CRM-431): copies placed in templates stay linked to the item. */
    synced: z.boolean().default(false),
});

/** "Update everywhere" (CRM-431): the copy's content, the item revision it was based on, and the template it comes from. */
export const savedItemSyncSchema = z.object({
    revision: z.number({ error: 'revision is required.' }).int().min(1),
    content: savedItemContentSchema,
    /** Left out of the update: the builder sending it saves its own copy. */
    templateId: z.preprocess((value) => (value === '' || value === null ? undefined : value), z.string().trim().min(1).max(50).optional()),
});
export const savedItemListQuerySchema = z.object({ module: pdfModuleSchema.default('QUOTATION') });

export const listQuerySchema = z.object({
    module: pdfModuleSchema.optional(),
    includeInactive: booleanQuery.optional(),
});

export const fieldsQuerySchema = z.object({ module: pdfModuleSchema.default('QUOTATION') });

/** GET /starters (CRM-432). */
export const startersQuerySchema = z.object({ module: pdfModuleSchema });

export const duplicateBodySchema = z.object({ name: name.optional() });

export const activeBodySchema = z.object({ isActive: z.boolean({ error: 'isActive must be true or false.' }) });

export const recordPdfQuerySchema = z.object({
    templateId: z.preprocess((value) => (value === '' ? undefined : value), z.string().trim().min(1).max(50).optional()),
    disposition: z.enum(['inline', 'attachment']).default('inline'),
});

// ─── Assets ─────────────────────────────────────────────────────────────────────

export const ASSET_MAX_BYTES = 1024 * 1024;

export const assetUploadSchema = z.object({
    fileName: z.string().trim().min(1, { message: 'File name is required.' }).max(200),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp'], { error: 'Only PNG, JPEG or WebP images are allowed.' }),
    /** Base64 (optionally a full data: URI). */
    data: z
        .string({ error: 'Image data is required.' })
        .min(8, { message: 'Image data is required.' })
        .max(Math.ceil((ASSET_MAX_BYTES * 4) / 3) + 128, { message: 'Images cannot exceed 1 MB.' }),
    key: z.preprocess(
        (value) => (value === '' || value === null ? undefined : value),
        z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{0,59}$/i, { message: 'Key may only contain letters, digits, ".", "_" and "-".' }).optional(),
    ),
});
export type AssetUploadInput = z.infer<typeof assetUploadSchema>;

export const assetKeyParamSchema = z.object({ key: z.string().trim().regex(/^[\w.-]{1,80}$/, { message: 'Invalid asset key.' }) });

// ─── Template files (CRM-429) ───────────────────────────────────────────────────

/** What a template file says it is, and the shape this code writes. A file from a newer CRM is refused. */
export const TEMPLATE_FILE_FORMAT = 'nandini-crm/pdf-template';
export const TEMPLATE_FILE_VERSION = 1;
/** Images one file may carry (each ≤ 1 MB, base64 inside the JSON): keeps an import under the route's 30 MB body. */
export const TEMPLATE_FILE_MAX_IMAGES = 20;

export const exportQuerySchema = z.object({
    /** `draft`: the saved, unpublished changes (the published version when there are none). */
    which: z.enum(['published', 'draft']).default('published'),
});

const fileImageSchema = z.object({
    key: z.string().regex(/^[\w.-]{1,80}$/, { message: 'Invalid image key.' }),
    fileName: assetUploadSchema.shape.fileName,
    mimeType: assetUploadSchema.shape.mimeType,
    data: assetUploadSchema.shape.data,
});

/**
 * An exported template file. `format` and `formatVersion` are checked first (templateFileHeaderSchema) so a file that
 * isn't a template, or comes from a newer CRM, gets a plain message instead of a list of schema problems.
 */
export const templateFileHeaderSchema = z.object(
    {
        format: z.literal(TEMPLATE_FILE_FORMAT, { error: 'This is not a PDF template file.' }),
        formatVersion: z.number({ error: 'This is not a PDF template file.' }).int().min(1),
    },
    { error: 'This is not a PDF template file.' },
);

export const templateFileSchema = templateFileHeaderSchema.extend({
    template: z.object({ name, module: pdfModuleSchema, description }),
    document: documentSchema,
    images: z
        .array(fileImageSchema)
        .max(TEMPLATE_FILE_MAX_IMAGES, { message: `A template file can carry at most ${TEMPLATE_FILE_MAX_IMAGES} images.` })
        .default([]),
});
export type TemplateFile = z.infer<typeof templateFileSchema>;
