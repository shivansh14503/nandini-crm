import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { SecretBoxError, type KeyRing } from './secretBox.js';

/**
 * Encryption of uploaded file contents at rest (RecordFile.data, CRM-340). AES-256-GCM with its own key ring,
 * FILES_ENCRYPTION_KEY, written like INTEGRATIONS_ENCRYPTION_KEY (one base64 32-byte key, or `k2:<b64>,k1:<b64>` with
 * the first one active), so the key can be rotated without losing older files.
 *
 * Stored bytes: `iv (12 B) | auth tag (16 B) | ciphertext`. The key id goes in RecordFile.encKeyId (NULL = the file was
 * stored before encryption was switched on, and is served as it is). Every file is bound to its row through the AAD
 * `RecordFile:<id>`, so bytes copied into another row no longer open. Errors never carry the key or the content.
 * `npm run files:encrypt` encrypts files stored before, and moves files to the active key after a rotation.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;

export const recordFileAad = (id: string): string => `RecordFile:${id}`;

/** Encrypts `plain` with the ring's active key; a fresh random IV for every file. */
export function encryptBytes(ring: KeyRing, plain: Buffer, aad: string): { data: Buffer; keyId: string } {
    const key = ring.keys.get(ring.activeKid);
    if (!key) throw new SecretBoxError('KEY_MISSING', `Active key "${ring.activeKid}" is not in the ring.`);
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
    return { data: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), keyId: ring.activeKid };
}

/** Decrypts bytes made by `encryptBytes`. Unknown key id → KEY_MISSING; any changed byte, other row or other key → TAMPERED. */
export function decryptBytes(ring: KeyRing, keyId: string, stored: Buffer, aad: string): Buffer {
    const key = ring.keys.get(keyId);
    if (!key) throw new SecretBoxError('KEY_MISSING', `Encrypted with key "${keyId}", which is not in FILES_ENCRYPTION_KEY.`);
    if (stored.length < IV_BYTES + TAG_BYTES) throw new SecretBoxError('FORMAT', 'Not an encrypted file.');
    try {
        const decipher = createDecipheriv('aes-256-gcm', key, stored.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
        decipher.setAAD(Buffer.from(aad, 'utf8'));
        decipher.setAuthTag(stored.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
        return Buffer.concat([decipher.update(stored.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
    } catch {
        throw new SecretBoxError('TAMPERED', 'The file does not open with its key (changed, moved to another row, or a different key with the same id).');
    }
}

/**
 * The process-wide file cipher, on the ring parsed from FILES_ENCRYPTION_KEY (env.ts validates and configures it at
 * start-up). Without a ring new files are stored unencrypted (start-up and Admin › System Health warn about it).
 */
let activeRing: KeyRing | null = null;

export function configureFileCipher(ring: KeyRing | null): void {
    activeRing = ring;
}

export const fileCipher = {
    ready: (): boolean => activeRing !== null,
    /** Encrypts with the active key, or returns the bytes as they are (keyId null) when no key is configured. */
    seal(plain: Buffer, id: string): { data: Buffer; keyId: string | null } {
        return activeRing ? encryptBytes(activeRing, plain, recordFileAad(id)) : { data: plain, keyId: null };
    },
    /** The file's content: decrypted when it was stored encrypted (`keyId` set), else as stored. */
    open(stored: Buffer, keyId: string | null, id: string): Buffer {
        if (!keyId) return stored;
        if (!activeRing) throw new SecretBoxError('NOT_CONFIGURED', 'FILES_ENCRYPTION_KEY is not set.');
        return decryptBytes(activeRing, keyId, stored, recordFileAad(id));
    },
};
