import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import { reencryptFile } from '../../scripts/encryptRecordFiles.js';
import { configureFileCipher, decryptBytes, encryptBytes, fileCipher, recordFileAad } from './fileCipher.js';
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
        const a = encryptBytes(ring1, content, recordFileAad('f1'));
        const b = encryptBytes(ring1, content, recordFileAad('f1'));
        assert.equal(a.keyId, 'k1');
        assert.ok(!a.data.includes(Buffer.from('Acme Traders')));
        assert.notDeepEqual(a.data, b.data);
        assert.equal(a.data.length, content.length + 28);
        assert.deepEqual(decryptBytes(ring1, 'k1', a.data, recordFileAad('f1')), content);
    });

    it('refuses bytes moved to another row, a changed byte, a short blob and an unknown key', () => {
        const { data } = encryptBytes(ring1, content, recordFileAad('f1'));
        assert.equal(code(() => decryptBytes(ring1, 'k1', data, recordFileAad('f2'))), 'TAMPERED');
        const changed = Buffer.from(data);
        changed[changed.length - 1] ^= 1;
        assert.equal(code(() => decryptBytes(ring1, 'k1', changed, recordFileAad('f1'))), 'TAMPERED');
        assert.equal(code(() => decryptBytes(ring1, 'k1', data.subarray(0, 10), recordFileAad('f1'))), 'FORMAT');
        assert.equal(code(() => decryptBytes(ring1, 'k9', data, recordFileAad('f1'))), 'KEY_MISSING');
    });

    it('stores and serves files unencrypted while no key is set, and keeps serving old files once one is', () => {
        assert.equal(fileCipher.ready(), false);
        const plain = fileCipher.seal(content, 'f1');
        assert.equal(plain.keyId, null);
        assert.deepEqual(plain.data, content);
        configureFileCipher(ring1);
        assert.deepEqual(fileCipher.open(plain.data, null, 'f1'), content);
        const sealed = fileCipher.seal(content, 'f1');
        assert.equal(sealed.keyId, 'k1');
        assert.deepEqual(fileCipher.open(sealed.data, sealed.keyId, 'f1'), content);
        configureFileCipher(null);
        assert.equal(code(() => fileCipher.open(sealed.data, 'k1', 'f1')), 'NOT_CONFIGURED');
    });

    it('files:encrypt encrypts unencrypted files, moves old-key files to the active key and skips current ones', () => {
        const fresh = reencryptFile(rotated, { id: 'f1', encKeyId: null, data: content });
        assert.equal(fresh?.keyId, 'k2');
        assert.deepEqual(decryptBytes(rotated, 'k2', fresh!.data, recordFileAad('f1')), content);

        const old = encryptBytes(ring1, content, recordFileAad('f2'));
        const moved = reencryptFile(rotated, { id: 'f2', encKeyId: 'k1', data: old.data });
        assert.equal(moved?.keyId, 'k2');
        assert.deepEqual(decryptBytes(rotated, 'k2', moved!.data, recordFileAad('f2')), content);

        assert.equal(reencryptFile(rotated, { id: 'f2', encKeyId: 'k2', data: moved!.data }), null);
        assert.equal(code(() => reencryptFile(rotated, { id: 'f3', encKeyId: 'k7', data: old.data })), 'KEY_MISSING');
    });
});
