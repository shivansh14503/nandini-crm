import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBytes, encryptBytes, ENCRYPTED_FILE_TABLES, fileAad, type EncryptedFileTable } from '../src/services/fileCipher.js';
import type { KeyRing } from '../src/services/secretBox.js';

/**
 * Encrypts stored files with the active key of FILES_ENCRYPTION_KEY: uploaded record files (RecordFile, CRM-340),
 * profile photos (UserPhoto) and PDF template images (PdfAsset, CRM-342).
 *   • files stored before encryption was switched on (encKeyId NULL) are encrypted;
 *   • after a key rotation, files on an older key are moved to the active one.
 *
 *   1. Set FILES_ENCRYPTION_KEY (API and worker) and restart, so new uploads are already encrypted.
 *   2. Back up the database, then run:   npm run files:encrypt -- --dry-run   (counts only)
 *                                        npm run files:encrypt
 *   Rotation: FILES_ENCRYPTION_KEY=k2:<new>,k1:<old>, restart, run it, then drop k1 once it reports 0 files left on it.
 *
 * Safe to run again at any time (files already on the active key are skipped) and while the CRM is in use: one file
 * is read and written at a time, and only if it hasn't changed meanwhile. Exit code 1 when a file can't be opened with
 * any key in the ring (it is left as it is and named by table and id only).
 */

export interface StoredFile {
    /** AAD of the row (`fileAad(table, id)`). */
    aad: string;
    encKeyId: string | null;
    data: Buffer;
}

/** Pure: the file's content encrypted with the active key, or null when it already is. Throws SecretBoxError when it can't be opened. */
export function reencryptFile(ring: KeyRing, file: StoredFile): { data: Buffer; keyId: string } | null {
    if (file.encKeyId === ring.activeKid) return null;
    const plain = file.encKeyId ? decryptBytes(ring, file.encKeyId, file.data, file.aad) : file.data;
    return encryptBytes(ring, plain, file.aad);
}

/** Per table: count by key, ids still to do, read one row, write it back only if its key is unchanged. */
interface TableAccess {
    countByKey(): Promise<{ encKeyId: string | null; count: number }[]>;
    pendingIds(activeKid: string): Promise<string[]>;
    read(id: string): Promise<{ encKeyId: string | null; data: Uint8Array } | null>;
    write(id: string, expectedKid: string | null, data: Buffer, keyId: string): Promise<boolean>;
}

type Prisma = (typeof import('../src/config/prisma.js'))['prisma'];

function tableAccess(prisma: Prisma, table: EncryptedFileTable): TableAccess {
    const pending = (activeKid: string) => ({ OR: [{ encKeyId: null }, { encKeyId: { not: activeKid } }] });
    const counts = (rows: { encKeyId: string | null; _count: { _all: number } }[]) => rows.map((r) => ({ encKeyId: r.encKeyId, count: r._count._all }));
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    switch (table) {
        case 'RecordFile':
            return {
                countByKey: async () => {
                    const rows = await prisma.recordFile.groupBy({ by: ['encKeyId'], _count: { _all: true } });
                    return counts(rows);
                },
                pendingIds: async (kid) => ids(await prisma.recordFile.findMany({ where: pending(kid), select: { id: true }, orderBy: { id: 'asc' } })),
                read: (id) => prisma.recordFile.findUnique({ where: { id }, select: { encKeyId: true, data: true } }),
                write: async (id, expectedKid, data, keyId) =>
                    (await prisma.recordFile.updateMany({ where: { id, encKeyId: expectedKid }, data: { data: new Uint8Array(data), encKeyId: keyId } })).count === 1,
            };
        case 'UserPhoto':
            return {
                countByKey: async () => {
                    const rows = await prisma.userPhoto.groupBy({ by: ['encKeyId'], _count: { _all: true } });
                    return counts(rows);
                },
                pendingIds: async (kid) => ids(await prisma.userPhoto.findMany({ where: pending(kid), select: { id: true }, orderBy: { id: 'asc' } })),
                read: (id) => prisma.userPhoto.findUnique({ where: { id }, select: { encKeyId: true, data: true } }),
                write: async (id, expectedKid, data, keyId) =>
                    (await prisma.userPhoto.updateMany({ where: { id, encKeyId: expectedKid }, data: { data: new Uint8Array(data), encKeyId: keyId } })).count === 1,
            };
        case 'PdfAsset':
            return {
                countByKey: async () => {
                    const rows = await prisma.pdfAsset.groupBy({ by: ['encKeyId'], _count: { _all: true } });
                    return counts(rows);
                },
                pendingIds: async (kid) => ids(await prisma.pdfAsset.findMany({ where: pending(kid), select: { id: true }, orderBy: { id: 'asc' } })),
                read: (id) => prisma.pdfAsset.findUnique({ where: { id }, select: { encKeyId: true, data: true } }),
                write: async (id, expectedKid, data, keyId) =>
                    (await prisma.pdfAsset.updateMany({ where: { id, encKeyId: expectedKid }, data: { data: new Uint8Array(data), encKeyId: keyId } })).count === 1,
            };
    }
}

async function main(): Promise<void> {
    const dryRun = process.argv.includes('--dry-run');
    const [{ ENV }, { parseKeyRing }, { prisma }] = await Promise.all([
        import('../src/config/env.js'),
        import('../src/services/secretBox.js'),
        import('../src/config/prisma.js'),
    ]);
    const ring = parseKeyRing(process.env.FILES_ENCRYPTION_KEY);
    if (!ring || !ENV.FILES.ENCRYPTION_KEY_CONFIGURED) {
        console.error('FILES_ENCRYPTION_KEY is not set: nothing can be encrypted. See docs/system-design.md §9.0.');
        process.exit(1);
    }
    let unreadable = 0;
    try {
        for (const table of ENCRYPTED_FILE_TABLES) {
            const access = tableAccess(prisma, table);
            const byKey = Object.fromEntries((await access.countByKey()).map((g) => [g.encKeyId ?? 'unencrypted', g.count]));
            // Ids first (small), then one file at a time so a large table never sits in memory.
            const pendingIds = await access.pendingIds(ring.activeKid);
            console.log(`${table}: ${JSON.stringify(byKey)}; ${pendingIds.length} to encrypt with ${ring.activeKid}.`);
            if (dryRun) continue;

            let done = 0;
            for (const id of pendingIds) {
                const row = await access.read(id);
                if (!row) continue;
                let next: { data: Buffer; keyId: string } | null;
                try {
                    next = reencryptFile(ring, { aad: fileAad(table, id), encKeyId: row.encKeyId, data: Buffer.from(row.data) });
                } catch (err) {
                    unreadable += 1;
                    console.log(`  unreadable: ${table} ${id} (${(err as { code?: string }).code ?? 'error'})`);
                    continue;
                }
                // Written only while the row still holds what was read.
                if (next && (await access.write(id, row.encKeyId, next.data, next.keyId))) done += 1;
                if (done > 0 && done % 100 === 0) console.log(`  … ${done} encrypted`);
            }
            console.log(`  ${done} encrypted.`);
        }
        console.log(dryRun ? 'Dry run: nothing written.' : `Done, ${unreadable} unreadable.`);
        process.exitCode = unreadable > 0 ? 1 : 0;
    } finally {
        await prisma.$disconnect();
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err: Error) => {
        console.error(`Encrypting files failed: ${err.message}`);
        process.exit(1);
    });
}
