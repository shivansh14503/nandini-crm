import { logger } from '../config/logger.js';
import { HttpError } from '../utils/httpError.js';
import { fileCipher } from './fileCipher.js';
import { SecretBoxError } from './secretBox.js';

/**
 * A stored file's content for a response or a PDF (RecordFile, UserPhoto, PdfAsset): decrypted when it was stored
 * encrypted. A key problem is logged with the row (`aad`) and key id only, never the key or the content, and becomes
 * `500 FILE_KEY_UNAVAILABLE`. Kept apart from fileCipher.ts, which env.ts loads before the logger exists.
 */
export function openStoredFile(stored: Buffer, keyId: string | null, aad: string): Buffer {
    try {
        return fileCipher.open(stored, keyId, aad);
    } catch (err) {
        if (!(err instanceof SecretBoxError)) throw err;
        logger.error({ file: aad, keyId, code: err.code }, `Stored file can't be decrypted: ${err.message}`);
        throw new HttpError("This file can't be opened right now: its encryption key is missing or wrong on the server. Ask your administrator.", 500, { code: 'FILE_KEY_UNAVAILABLE' });
    }
}
