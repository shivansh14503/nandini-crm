import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { RECORD_FILE_LARGEST_BYTES, recordFileByteLimit, recordFileService, recordFileStore } from './recordFile.service.js';

const user = (role: string, username: string): AuthUser => ({ id: 1, username, role });
const owner = user('Sales Executive', 'palak');
const stranger = user('Sales Executive', 'rohan');
const admin = user('Admin', 'admin');
const file = { data: new Uint8Array(Buffer.from('%PDF-1.7')), encKeyId: null, mimeType: 'application/pdf', fileName: 'po.pdf', module: 'opportunities', createdBy: 'palak' };
const isNotFound = (err: unknown) => err instanceof HttpError && err.statusCode === 404;

function stub(opportunities: { assignedTo: string | null; createdBy: string }[]) {
    mock.method(recordFileStore, 'find', async () => file);
    mock.method(recordFileStore, 'opportunitiesOf', async () => opportunities);
}

describe('recordFileService.get: opportunity files (CRM-340)', () => {
    afterEach(() => {
        mock.restoreAll();
        setSnapshotForTests(null);
    });

    it('opens for who may see the opportunity, and is "not found" for anyone else', async () => {
        stub([{ assignedTo: 'palak', createdBy: 'palak' }]);
        const opened = await recordFileService.get('f1', owner);
        assert.equal(opened.data.toString(), '%PDF-1.7');
        assert.equal(opened.inline, true);
        await assert.rejects(recordFileService.get('f1', stranger), isNotFound);
        assert.equal((await recordFileService.get('f1', admin)).fileName, 'po.pdf');
    });

    it('a file on no saved opportunity yet opens only for who uploaded it', async () => {
        stub([]);
        assert.equal((await recordFileService.get('f1', owner)).fileName, 'po.pdf');
        await assert.rejects(recordFileService.get('f1', stranger), isNotFound);
    });
});

describe('recordFileService.upload: the multipart upload is checked before anything is stored (code review P3)', () => {
    const pdf = Buffer.from('%PDF-1.7 …');
    const refused = (message: RegExp) => (err: unknown) => err instanceof HttpError && err.statusCode === 400 && message.test(err.message);

    it("refuses a file the reader cut off at the module's limit, and one over it", async () => {
        await assert.rejects(recordFileService.upload({ fields: { module: 'opportunities', fileName: 'po.pdf' }, data: pdf, truncated: true }, owner), refused(/cannot exceed 10 MB/));
        const big = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
        pdf.copy(big);
        await assert.rejects(recordFileService.upload({ fields: { module: 'opportunities', fileName: 'po.pdf' }, data: big, truncated: false }, owner), refused(/cannot exceed 10 MB/));
    });

    it('refuses an empty file, a type the module does not take and content that is not its type', async () => {
        await assert.rejects(recordFileService.upload({ fields: { module: 'opportunities', fileName: 'po.pdf' }, data: Buffer.alloc(0), truncated: false }, owner), refused(/empty/));
        await assert.rejects(recordFileService.upload({ fields: { module: 'opportunities', fileName: 'data.zip' }, data: pdf, truncated: false }, owner), refused(/Only PDF/));
        await assert.rejects(recordFileService.upload({ fields: { module: 'opportunities', fileName: 'po.pdf' }, data: Buffer.from('MZ…'), truncated: false }, owner), refused(/doesn't match/));
    });

    it('needs a module it knows and a file name', async () => {
        await assert.rejects(recordFileService.upload({ fields: { module: 'leads', fileName: 'po.pdf' }, data: pdf, truncated: false }, owner));
        await assert.rejects(recordFileService.upload({ fields: { module: 'opportunities', fileName: '' }, data: pdf, truncated: false }, owner));
    });
});

describe('recordFileByteLimit', () => {
    it("is the module's own limit once the form named it, else the largest", () => {
        assert.equal(recordFileByteLimit('opportunities'), 10 * 1024 * 1024);
        assert.equal(recordFileByteLimit('development-projects'), 25 * 1024 * 1024);
        assert.equal(recordFileByteLimit(undefined), RECORD_FILE_LARGEST_BYTES);
        assert.equal(recordFileByteLimit('toString'), RECORD_FILE_LARGEST_BYTES);
    });
});
