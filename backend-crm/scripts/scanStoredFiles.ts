import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EncryptedFileTable } from '../src/services/fileCipher.js';

/**
 * Scans stored files with ClamAV (CRM-344): uploaded record files (RecordFile), profile photos (UserPhoto) and PDF
 * template images (PdfAsset).
 *   • by default the files not scanned yet: stored before scanning existed, while scanning was off, or while the
 *     scanner was down with VIRUS_SCAN_WHEN_DOWN=allow;
 *   • `--all` re-checks every file not already marked infected (e.g. once a month, with the newest definitions).
 *
 *   npm run files:scan -- --dry-run      (counts only)
 *   npm run files:scan                   (or: npm run files:scan -- --all)
 *
 * A clean file is marked clean. An infected file is marked infected: downloads of it stop (403 FILE_INFECTED), PDFs
 * leave the image out, and it is audited and alerted to the Monitoring admins. Nothing is deleted. Safe to run again
 * and while the CRM is in use; it stops (exit code 1) when the scanner can't be reached. Exit code 2 when it found a virus.
 */

/** Which rows a run checks. Pure. */
export function scanWhere(all: boolean): { OR: ({ scanStatus: null } | { scanStatus: string } | { scanStatus: { not: string } })[] } {
    return all ? { OR: [{ scanStatus: null }, { scanStatus: { not: 'infected' } }] } : { OR: [{ scanStatus: null }, { scanStatus: 'unscanned' }] };
}

interface Row {
    data: Uint8Array;
    encKeyId: string | null;
    scanStatus: string | null;
    fileName: string;
    uploadedBy: string | null;
}

async function main(): Promise<void> {
    const dryRun = process.argv.includes('--dry-run');
    const all = process.argv.includes('--all');
    const [{ ENV }, { prisma }, { fileAad, fileCipher, ENCRYPTED_FILE_TABLES }, { checkFile }, { noteVirusFound }] = await Promise.all([
        import('../src/config/env.js'),
        import('../src/config/prisma.js'),
        import('../src/services/fileCipher.js'),
        import('../src/modules/files/uploadScan.js'),
        import('../src/modules/security-alerts/securityAlert.signals.js'),
    ]);
    if (!ENV.VIRUS_SCAN.HOST) {
        console.error('CLAMAV_HOST is not set: nothing can be scanned. See docs/system-design.md §9.0.');
        process.exit(1);
    }
    const where = scanWhere(all);
    type Access = {
        ids(): Promise<string[]>;
        read(id: string): Promise<Row | null>;
        mark(id: string, from: string | null, to: 'clean' | 'infected'): Promise<boolean>;
    };
    const access = (table: EncryptedFileTable): Access => {
        switch (table) {
            case 'RecordFile':
                return {
                    ids: async () => (await prisma.recordFile.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } })).map((r) => r.id),
                    read: async (id) => {
                        const r = await prisma.recordFile.findUnique({ where: { id }, select: { data: true, encKeyId: true, scanStatus: true, fileName: true, createdBy: true } });
                        return r && { ...r, uploadedBy: r.createdBy };
                    },
                    mark: async (id, from, to) => (await prisma.recordFile.updateMany({ where: { id, scanStatus: from }, data: { scanStatus: to } })).count === 1,
                };
            case 'UserPhoto':
                return {
                    ids: async () => (await prisma.userPhoto.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } })).map((r) => r.id),
                    read: async (id) => {
                        const r = await prisma.userPhoto.findUnique({ where: { id }, select: { data: true, encKeyId: true, scanStatus: true, user: { select: { username: true } } } });
                        return r && { data: r.data, encKeyId: r.encKeyId, scanStatus: r.scanStatus, fileName: 'profile photo', uploadedBy: r.user.username };
                    },
                    mark: async (id, from, to) => (await prisma.userPhoto.updateMany({ where: { id, scanStatus: from }, data: { scanStatus: to } })).count === 1,
                };
            case 'PdfAsset':
                return {
                    ids: async () => (await prisma.pdfAsset.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } })).map((r) => r.id),
                    read: async (id) => {
                        const r = await prisma.pdfAsset.findUnique({ where: { id }, select: { data: true, encKeyId: true, scanStatus: true, fileName: true, createdBy: true } });
                        return r && { ...r, uploadedBy: r.createdBy };
                    },
                    mark: async (id, from, to) => (await prisma.pdfAsset.updateMany({ where: { id, scanStatus: from }, data: { scanStatus: to } })).count === 1,
                };
        }
    };
    const WHERE_LABELS: Record<EncryptedFileTable, string> = { RecordFile: 'Uploaded file', UserPhoto: 'Profile photo', PdfAsset: 'PDF template image' };

    let infected = 0;
    try {
        for (const table of ENCRYPTED_FILE_TABLES) {
            const a = access(table);
            const ids = await a.ids();
            console.log(`${table}: ${ids.length} file(s) to scan${all ? ' (all)' : ''}.`);
            if (dryRun) continue;
            let clean = 0;
            for (const id of ids) {
                const row = await a.read(id);
                if (!row) continue;
                const content = fileCipher.open(Buffer.from(row.data), row.encKeyId, fileAad(table, id));
                const verdict = await checkFile(content);
                if (verdict.result === 'down' || verdict.result === 'error' || verdict.result === 'off') {
                    console.error(`  The scanner could not check ${table} ${id}: ${verdict.result === 'off' ? 'scanning is off' : verdict.message}. Stopping.`);
                    process.exitCode = 1;
                    return;
                }
                if (verdict.result === 'clean') {
                    if (await a.mark(id, row.scanStatus, 'clean')) clean += 1;
                    continue;
                }
                if (!(await a.mark(id, row.scanStatus, 'infected'))) continue;
                infected += 1;
                console.log(`  INFECTED: ${table} ${id} (${verdict.signature}): downloads blocked.`);
                await noteVirusFound({
                    kind: table,
                    whereLabel: WHERE_LABELS[table],
                    fileName: row.fileName,
                    signature: verdict.signature,
                    sizeBytes: content.length,
                    username: row.uploadedBy,
                    stored: true,
                    fileRef: `${table}:${id}`,
                });
            }
            console.log(`  ${clean} clean.`);
        }
        console.log(dryRun ? 'Dry run: nothing scanned.' : `Done: ${infected} infected file(s) found.`);
        if (infected > 0) process.exitCode = 2;
    } finally {
        await prisma.$disconnect();
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err: Error) => {
        console.error(`Scanning files failed: ${err.message}`);
        process.exit(1);
    });
}
