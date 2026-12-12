import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { documentSchema, type PdfDocument } from './document/index.js';
import { parseStoredDocument } from './pdfTemplate.mapper.js';
import { addVersion, nextVersionNo } from './pdfTemplate.service.js';
import { SYSTEM_TEMPLATES, type SystemTemplate } from './systemTemplates/index.js';

const SEED_USER = 'system';

/** Document content without ids (system documents get fresh ids on every build). */
const withoutIds = (doc: PdfDocument): string => JSON.stringify(doc, (key, value: unknown) => (key === 'id' ? undefined : value));

function contentOf(t: SystemTemplate) {
    const document = documentSchema.parse(t.build());
    return {
        document,
        data: { description: t.description, pageSize: document.page.size, orientation: document.page.orientation, documentJson: JSON.stringify(document) },
    };
}

/**
 * Idempotent: inserts missing system templates, refreshes the content of existing ones when the code changed
 * (bumping their version; isActive is left as admins set it). Non-system templates are never touched. No template
 * is a module default (CRM-451).
 */
export async function ensurePdfTemplatesSeeded(): Promise<void> {
    let created = 0;
    let refreshed = 0;

    for (const template of SYSTEM_TEMPLATES) {
        const { document, data } = contentOf(template);
        const existing = await prisma.pdfTemplate.findFirst({ where: { module: template.module, name: template.name, isSystem: true } });
        if (!existing) {
            await prisma.$transaction(async (tx) => {
                const row = await tx.pdfTemplate.create({
                    data: { name: template.name, module: template.module, isSystem: true, isActive: true, ...data, createdBy: SEED_USER, updatedBy: SEED_USER },
                });
                await addVersion(tx, row.id, 1, data.documentJson, SEED_USER, null);
            });
            created++;
            continue;
        }
        const stored = parseStoredDocument(existing.documentJson);
        const sameDocument = stored !== null && withoutIds(stored) === withoutIds(document);
        const unchanged = !existing.isDeleted && existing.description === data.description && sameDocument;
        if (unchanged) continue;
        // A changed built-in layout is published as the template's next version (CRM-366), so its history shows it.
        await prisma.$transaction(async (tx) => {
            const versionNo = sameDocument ? existing.publishedVersionNo : await nextVersionNo(tx, existing.id);
            await tx.pdfTemplate.update({
                where: { id: existing.id },
                data: {
                    ...(sameDocument ? { description: data.description } : { ...data, publishedVersionNo: versionNo }),
                    draftJson: null,
                    isDeleted: false,
                    deletedAt: null,
                    version: { increment: 1 },
                    updatedBy: SEED_USER,
                },
            });
            if (!sameDocument) await addVersion(tx, existing.id, versionNo, data.documentJson, SEED_USER, 'Built-in layout updated');
        });
        refreshed++;
    }

    if (created || refreshed) logger.info({ created, refreshed }, 'PDF system templates seeded');
}

/** Boot-time wrapper: a seeding failure (e.g. migration not applied yet) must not stop the API. */
export async function seedPdfTemplatesSafely(): Promise<void> {
    try {
        await ensurePdfTemplatesSeeded();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'PDF template seeding skipped');
    }
}
