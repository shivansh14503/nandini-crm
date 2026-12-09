import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { recordFileService, recordFileStore } from './recordFile.service.js';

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
