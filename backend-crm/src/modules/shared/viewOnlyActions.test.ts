import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { approvalService } from '../approvals/approval.service.js';
import { customerEmailService } from '../customer-emails/customerEmail.service.js';
import { leadService } from '../leads/lead.service.js';
import { mergeFieldsService } from '../merge-fields/mergeFields.service.js';
import type { PdfRecordAccess } from '../pdf/contexts/contextTypes.js';
import { PDF_MODULE_ADAPTERS } from '../pdf/moduleAdapters.js';
import { pdfRenderService } from '../pdf/pdfRender.service.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { VIEW_ONLY_RECORD_MESSAGE } from './recordEditAccess.js';

/**
 * CRM-489: the action routes of a record (customer email, record PDF, Send for approval) refuse a record the user can
 * only view, before they do anything else.
 */

const READER: AuthUser = { id: 1, username: 'palak', role: 'Reader' };
const theirLead = { id: 'l1', leadCode: 'LD-1', name: 'Ravi', assignedTo: 'nupur', createdBy: 'nupur' };
const isViewOnly = (err: unknown) => err instanceof HttpError && err.statusCode === 403 && err.message === VIEW_ONLY_RECORD_MESSAGE;

function useReaderRole(): void {
    setSnapshotForTests([{ name: 'Reader', adminPanel: false, permissions: { leads: { view: 'all', create: 'all', edit: 'own', delete: 'none' } } }]);
}

describe('view-only records refuse their actions (CRM-489)', () => {
    afterEach(() => {
        mock.restoreAll();
        setSnapshotForTests(null);
    });

    it("doesn't email a customer from a record the user can't edit", async () => {
        useReaderRole();
        mock.method(mergeFieldsService, 'dataFor', async () => ({ lead: theirLead }));
        await assert.rejects(customerEmailService.send({ module: 'leads', recordId: 'l1' }, { to: ['ravi@acme.in'], subject: 'Hi', body: 'Hello' }, READER), isViewOnly);
    });

    it("doesn't ask for approval of a record the user can't edit", async () => {
        useReaderRole();
        mock.method(leadService, 'getById', async () => theirLead);
        await assert.rejects(approvalService.submit('leads', 'l1', READER), isViewOnly);
    });

    it('prints a record only with Edit on it (the adapter is asked for `edit`)', async () => {
        const asked: (PdfRecordAccess | undefined)[] = [];
        mock.method(PDF_MODULE_ADAPTERS.LEAD, 'loadRecordMeta', async (_id: string, _user: AuthUser, access?: PdfRecordAccess) => {
            asked.push(access);
            throw HttpError.forbidden('no');
        });
        await assert.rejects(pdfRenderService.renderRecordPdf({ module: 'LEAD', recordId: 'l1', user: READER }), (err: unknown) => err instanceof HttpError && err.statusCode === 403);
        assert.deepEqual(asked, ['edit']);
    });
});
