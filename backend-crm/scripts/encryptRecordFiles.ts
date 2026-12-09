import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBytes, encryptBytes, recordFileAad } from '../src/services/fileCipher.js';
import type { KeyRing } from '../src/services/secretBox.js';

/**
 * Encrypts uploaded files (RecordFile) with the active key of FILES_ENCRYPTION_KEY (CRM-340):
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
 * any key in the ring (it is left as it is and named by id only).
 */

export interface StoredFile {
    id: string;
    encKeyId: string | null;
    data: Buffer;
}

/** Pure: the file's content encrypted with the active key, or null when it already is. Throws SecretBoxError when it can't be opened. */
export function reencryptFile(ring: KeyRing, file: StoredFile): { data: Buffer; keyId: string } | null {
    if (file.encKeyId === ring.activeKid) return null;
    const aad = recordFileAad(file.id);
    const plain = file.encKeyId ? decryptBytes(ring, file.encKeyId, file.data, aad) : file.data;
    return encryptBytes(ring, plain, aad);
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
        console.error('FILES_ENCRYPTION_KEY is not set: nothing can be encrypted. See docs/system-design.md §9 (file encryption).');
        process.exit(1);
    }
    try {
        const groups = await prisma.recordFile.groupBy({ by: ['encKeyId'], _count: { _all: true } });
        const byKey = Object.fromEntries(groups.map((g) => [g.encKeyId ?? 'unencrypted', g._count._all]));
        console.log(`RecordFile: ${JSON.stringify(byKey)}; active key ${ring.activeKid}.`);

        // Ids first (small), then one file at a time so a large table never sits in memory.
        const pending = await prisma.recordFile.findMany({
            where: { OR: [{ encKeyId: null }, { encKeyId: { not: ring.activeKid } }] },
            select: { id: true },
            orderBy: { id: 'asc' },
        });
        console.log(`  ${pending.length} file(s) to encrypt with ${ring.activeKid}.`);
        if (dryRun) {
            console.log('Dry run: nothing written.');
            return;
        }

        let done = 0;
        let unreadable = 0;
        for (const { id } of pending) {
            const row = await prisma.recordFile.findUnique({ where: { id }, select: { id: true, encKeyId: true, data: true } });
            if (!row) continue;
            let next: { data: Buffer; keyId: string } | null;
            try {
                next = reencryptFile(ring, { id: row.id, encKeyId: row.encKeyId, data: Buffer.from(row.data) });
            } catch (err) {
                unreadable += 1;
                console.log(`  unreadable: ${id} (${(err as { code?: string }).code ?? 'error'})`);
                continue;
            }
            if (!next) continue;
            // Written only while the row still holds what was read.
            const result = await prisma.recordFile.updateMany({
                where: { id, encKeyId: row.encKeyId },
                data: { data: new Uint8Array(next.data), encKeyId: next.keyId },
            });
            if (result.count === 1) done += 1;
            if (done > 0 && done % 100 === 0) console.log(`  … ${done} encrypted`);
        }
        console.log(`Done: ${done} file(s) encrypted with ${ring.activeKid}, ${unreadable} unreadable.`);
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
