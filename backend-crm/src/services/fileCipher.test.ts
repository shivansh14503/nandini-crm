import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import { reencryptFile } from '../../scripts/encryptRecordFiles.js';
import { HttpError } from '../utils/httpError.js';
import { configureFileCipher, decryptBytes, encryptBytes, fileAad, fileCipher } from './fileCipher.js';
import { openStoredFile } from './storedFile.js';
import { parseKeyRing, SecretBoxError, type KeyRing } from './secretBox.js';

const k1 = randomBytes(32).toString('base64');
const k2 = randomBytes(32).toString('base64');
const ring1 = parseKeyRing(`k1:${k1}`) as KeyRing;
const rotated = parseKeyRing(`k2:${k2},k1:${k1}`) as KeyRing;
const content = Buffer.from('%PDF-1.7 quotation for Acme Traders');
const code = (fn: () => unknown) => {
    try {
        fn();
    } catch (err) {
        return err instanceof SecretBoxError ? err.code : 'other';
    }
    return 'none';
};

describe('file encryption (CRM-340)', () => {
    afterEach(() => configureFileCipher(null));

    it('round-trips, hides the content and uses a fresh IV for every file', () => {
        const a = encryptBytes(ring1, content, fileAad('RecordFile', 'f1'));
        const b = encryptBytes(ring1, content, fileAad('RecordFile', 'f1'));
        assert.equal(a.keyId, 'k1');
        assert.ok(!a.data.includes(Buffer.from('Acme Traders')));
        assert.notDeepEqual(a.data, b.data);
        assert.equal(a.data.length, content.length + 28);
        assert.deepEqual(decryptBytes(ring1, 'k1', a.data, fileAad('RecordFile', 'f1')), content);
    });

    it('refuses bytes moved to another row, a changed byte, a short blob and an unknown key', () => {
        const { data } = encryptBytes(ring1, content, fileAad('RecordFile', 'f1'));
        assert.equal(code(() => decryptBytes(ring1, 'k1', data, fileAad('RecordFile', 'f2'))), 'TAMPERED');
        const changed = Buffer.from(data);
        changed[changed.length - 1] ^= 1;
        assert.equal(code(() => decryptBytes(ring1, 'k1', changed, fileAad('RecordFile', 'f1'))), 'TAMPERED');
        assert.equal(code(() => decryptBytes(ring1, 'k1', data.subarray(0, 10), fileAad('RecordFile', 'f1'))), 'FORMAT');
        assert.equal(code(() => decryptBytes(ring1, 'k9', data, fileAad('RecordFile', 'f1'))), 'KEY_MISSING');
    });

    it('stores and serves files unencrypted while no key is set, and keeps serving old files once one is', () => {
        assert.equal(fileCipher.ready(), false);
        const plain = fileCipher.seal(content, fileAad('RecordFile', 'f1'));
        assert.equal(plain.keyId, null);
        assert.deepEqual(plain.data, content);
        configureFileCipher(ring1);
        assert.deepEqual(fileCipher.open(plain.data, null, fileAad('RecordFile', 'f1')), content);
        const sealed = fileCipher.seal(content, fileAad('RecordFile', 'f1'));
        assert.equal(sealed.keyId, 'k1');
        assert.deepEqual(fileCipher.open(sealed.data, sealed.keyId, fileAad('RecordFile', 'f1')), content);
        configureFileCipher(null);
        assert.equal(code(() => fileCipher.open(sealed.data, 'k1', fileAad('RecordFile', 'f1'))), 'NOT_CONFIGURED');
    });

    it('files:encrypt encrypts unencrypted files, moves old-key files to the active key and skips current ones', () => {
        const fresh = reencryptFile(rotated, { aad: fileAad('RecordFile', 'f1'), encKeyId: null, data: content });
        assert.equal(fresh?.keyId, 'k2');
        assert.deepEqual(decryptBytes(rotated, 'k2', fresh!.data, fileAad('RecordFile', 'f1')), content);

        const old = encryptBytes(ring1, content, fileAad('RecordFile', 'f2'));
        const moved = reencryptFile(rotated, { aad: fileAad('RecordFile', 'f2'), encKeyId: 'k1', data: old.data });
        assert.equal(moved?.keyId, 'k2');
        assert.deepEqual(decryptBytes(rotated, 'k2', moved!.data, fileAad('RecordFile', 'f2')), content);

        assert.equal(reencryptFile(rotated, { aad: fileAad('RecordFile', 'f2'), encKeyId: 'k2', data: moved!.data }), null);
        assert.equal(code(() => reencryptFile(rotated, { aad: fileAad('RecordFile', 'f3'), encKeyId: 'k7', data: old.data })), 'KEY_MISSING');
    });

    it('binds photos and PDF images to their own table, and answers a key problem with FILE_KEY_UNAVAILABLE', () => {
        configureFileCipher(ring1);
        const photo = fileCipher.seal(content, fileAad('UserPhoto', 'p1'));
        assert.deepEqual(openStoredFile(photo.data, photo.keyId, fileAad('UserPhoto', 'p1')), content);
        // Same id in another table: refused.
        assert.throws(
            () => openStoredFile(photo.data, photo.keyId, fileAad('PdfAsset', 'p1')),
            (err: unknown) => err instanceof HttpError && err.statusCode === 500 && err.code === 'FILE_KEY_UNAVAILABLE',
        );
        assert.deepEqual(openStoredFile(content, null, fileAad('PdfAsset', 'a1')), content);
    });
});
