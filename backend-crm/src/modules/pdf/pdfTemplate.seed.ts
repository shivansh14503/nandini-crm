import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { documentSchema, type PdfDocument } from './document/index.js';
import { PDF_MODULES } from './pdf.types.js';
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
 * (bumping their version; isActive / isDefault are left as admins set them) and gives each module a default
 * (its Classic template) when it has none. Non-system templates are never touched.
 */
export async function ensurePdfTemplatesSeeded(): Promise<void> {
    let created = 0;
    let refreshed = 0;
    let defaulted = 0;

    for (const template of SYSTEM_TEMPLATES) {
        const { document, data } = contentOf(template);
        const existing = await prisma.pdfTemplate.findFirst({ where: { module: template.module, name: template.name, isSystem: true } });
        if (!existing) {
            await prisma.$transaction(async (tx) => {
                const row = await tx.pdfTemplate.create({
                    data: { name: template.name, module: template.module, isSystem: true, isActive: true, isDefault: false, ...data, createdBy: SEED_USER, updatedBy: SEED_USER },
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

    for (const module of PDF_MODULES) {
        const hasDefault = await prisma.pdfTemplate.findFirst({ where: { module, isDefault: true, isActive: true, isDeleted: false }, select: { id: true } });
        if (hasDefault) continue;
        const candidateName = SYSTEM_TEMPLATES.find((t) => t.module === module && t.isDefaultCandidate)?.name;
        const candidate =
            (candidateName
                ? await prisma.pdfTemplate.findFirst({ where: { module, name: candidateName, isSystem: true, isActive: true, isDeleted: false } })
                : null) ?? (await prisma.pdfTemplate.findFirst({ where: { module, isSystem: true, isActive: true, isDeleted: false }, orderBy: { name: 'asc' } }));
        if (!candidate) continue;
        await prisma.$transaction([
            prisma.pdfTemplate.updateMany({ where: { module, isDefault: true }, data: { isDefault: false } }),
            prisma.pdfTemplate.update({ where: { id: candidate.id }, data: { isDefault: true, version: { increment: 1 } } }),
        ]);
        defaulted++;
    }

    if (created || refreshed || defaulted) logger.info({ created, refreshed, defaulted }, 'PDF system templates seeded');
}

/** Boot-time wrapper: a seeding failure (e.g. migration not applied yet) must not stop the API. */
export async function seedPdfTemplatesSafely(): Promise<void> {
    try {
        await ensurePdfTemplatesSeeded();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'PDF template seeding skipped');
    }
}
