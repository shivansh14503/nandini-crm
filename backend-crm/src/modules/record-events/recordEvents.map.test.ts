import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { recordEventsFromAuditRows, recordEventTypeOf, type AuditRowLike } from './recordEvents.map.js';

const row = (values: Partial<AuditRowLike>): AuditRowLike => ({
    category: 'DATA',
    action: 'UPDATE',
    module: 'leads',
    entityType: 'Lead',
    entityId: '42',
    changedFields: '|status|rating|',
    changesJson: '{"status":{"from":"New","to":"In Process"}}',
    changedBy: 'palak',
    source: 'UI',
    requestId: 'req-1',
    ...values,
});

describe('record events from audit rows', () => {
    it('maps record actions to event types', () => {
        const type = (action: string) => recordEventTypeOf(row({ action }));
        assert.equal(type('CREATE'), 'created');
        assert.equal(type('UPDATE'), 'updated');
        assert.equal(type('STATUS_CHANGE'), 'updated');
        assert.equal(type('FOLLOW_UP'), 'updated');
        assert.equal(type('REVERT'), 'updated');
        assert.equal(type('DELETE'), 'deleted');
        assert.equal(type('RESTORE'), 'restored');
        assert.equal(type('CONVERT'), 'converted');
        assert.equal(type('EMAIL_CHECK'), undefined);
        assert.equal(type('RSVP'), undefined);
        assert.equal(type('PDF_GENERATED'), undefined);
    });

    it('skips admin settings, users, imports and security entries', () => {
        assert.equal(recordEventTypeOf(row({ category: 'CONFIG', entityType: 'FormField' })), undefined);
        assert.equal(recordEventTypeOf(row({ entityType: 'User' })), undefined);
        assert.equal(recordEventTypeOf(row({ entityType: 'Import', action: 'IMPORT' })), undefined);
        assert.equal(recordEventTypeOf(row({ category: 'SECURITY', action: 'ACCESS_DENIED' })), undefined);
        for (const entityType of ['Organization', 'Contact', 'Opportunity', 'SubOpportunity', 'Quotation', 'Product', 'Ticket', 'Contract', 'Activity', 'Referral']) {
            assert.equal(recordEventTypeOf(row({ entityType })), 'updated', entityType);
        }
    });

    it('keeps the diff of updates only, in order', () => {
        const events = recordEventsFromAuditRows([
            row({ action: 'CREATE', changesJson: '{"name":"x"}', changedFields: null }),
            row({ entityType: 'User' }),
            row({}),
            row({ action: 'DELETE', changedFields: '|x|' }),
        ]);
        assert.deepEqual(
            events.map((e) => [e.type, e.changedFields, e.changesJson]),
            [
                ['created', null, null],
                ['updated', '|status|rating|', '{"status":{"from":"New","to":"In Process"}}'],
                ['deleted', null, null],
            ],
        );
        assert.deepEqual(
            { module: events[1].module, entityType: events[1].entityType, entityId: events[1].entityId, actor: events[1].actor, source: events[1].source, requestId: events[1].requestId, auditAction: events[1].auditAction },
            { module: 'leads', entityType: 'Lead', entityId: '42', actor: 'palak', source: 'UI', requestId: 'req-1', auditAction: 'UPDATE' },
        );
    });
});

describe('sub-opportunity events (CRM-640)', () => {
    it('names the sub-opportunities module, while the audit row stays under Opportunities', () => {
        const [event] = recordEventsFromAuditRows([row({ module: 'opportunities', entityType: 'SubOpportunity', changedFields: '|invoiceNo|', changesJson: '{"invoiceNo":{"from":"","to":"INV-1"}}' })]);
        assert.equal(event.module, 'sub-opportunities');
        assert.equal(event.type, 'updated');
        const [deal] = recordEventsFromAuditRows([row({ module: 'opportunities', entityType: 'Opportunity' })]);
        assert.equal(deal.module, 'opportunities');
    });
});

describe('record merge events (DAT-02)', () => {
    it('maps MERGE to updated and MERGED_INTO to merged; the undo writes REVERT (updated) and RESTORE (restored)', () => {
        const type = (action: string) => recordEventTypeOf(row({ action }));
        assert.equal(type('MERGE'), 'updated');
        assert.equal(type('MERGED_INTO'), 'merged');
        assert.equal(type('REVERT'), 'updated');
        assert.equal(type('RESTORE'), 'restored');
    });
});
