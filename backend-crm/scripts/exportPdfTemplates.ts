import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Exports the PDF templates admins made (and their saved sections / blocks) as golden render corpus files (CRM-365;
 * src/modules/pdf/golden):
 *
 *   npm run pdf:export-templates                       writes to ./pdf-golden-export
 *   npm run pdf:export-templates -- --out DIR          writes to DIR
 *   npm run pdf:export-templates -- --keep-text        keeps names, company details and typed words (default: blanked)
 *
 * Read only. Run it from backend-crm with the production .env (DATABASE_URL). System templates are left out (the
 * corpus renders them from code), and so are deleted templates. Copy the files into src/modules/pdf/golden/templates
 * and run `npm run pdf:golden -- --update` on a commit whose renderer is known to print them right.
 */

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const outAt = args.indexOf('--out');
    const outDir = path.resolve(outAt >= 0 && args[outAt + 1] ? args[outAt + 1] : 'pdf-golden-export');
    const { toCorpusFiles } = await import('../src/modules/pdf/golden/exportTemplates.js');
    const { prisma } = await import('../src/config/prisma.js');
    try {
        const [templates, savedItems] = await Promise.all([
            prisma.pdfTemplate.findMany({ where: { isSystem: false, isDeleted: false }, select: { name: true, documentJson: true }, orderBy: { createdAt: 'asc' } }),
            prisma.pdfSavedItem.findMany({ where: { isDeleted: false }, select: { name: true, contentJson: true }, orderBy: { createdAt: 'asc' } }),
        ]);
        const files = toCorpusFiles(templates, savedItems, { keepText: args.includes('--keep-text') });
        mkdirSync(outDir, { recursive: true });
        for (const file of files) writeFileSync(path.join(outDir, file.fileName), file.json);
        console.log(`Wrote ${templates.length} templates and ${savedItems.length} saved items to ${outDir}`);
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
});
