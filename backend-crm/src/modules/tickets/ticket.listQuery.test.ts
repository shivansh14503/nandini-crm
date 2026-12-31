import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { searchSql, sortExprFor } from './ticket.listQuery.js';

const configs = { fieldsByModule: { tickets: [] }, categories: [] } as unknown as FormConfigsPayload;

describe('ticket list search', () => {
    it('uses the code prefix only while ticket numbers are shown', () => {
        const shown = searchSql('tkt-0042', { extra: { showNumber: true } });
        assert.ok(shown);
        assert.match(shown.sql, /\[t\]\.\[ticketNumber\] LIKE \?$/);
        assert.deepEqual(shown.values, ['TKT-0042%']);
        const hidden = searchSql('tkt-0042', { extra: { showNumber: false } });
        assert.ok(hidden);
        assert.doesNotMatch(hidden.sql, /ticketNumber/);
    });

    it('matches the assignee full name and escapes LIKE wildcards', () => {
        const sql = searchSql('50%_off', { extra: { showNumber: false } });
        assert.ok(sql);
        assert.match(sql.sql, /\[u\]\.\[fullName\] LIKE/);
        assert.ok(sql.values.includes('%50[%][_]off%'));
    });

    it('adds the stored forms of a complete phone number', () => {
        const sql = searchSql('+91 98112 34567', { extra: { showNumber: false } });
        assert.ok(sql);
        assert.match(sql.sql, /\[t\]\.\[contactNumber\] IN \(/);
        assert.ok(sql.values.includes('+919811234567'));
    });
});

describe('ticket list sort', () => {
    it('orders priority and status by workflow, unknown values first', () => {
        const pri = sortExprFor('ticketPriority', { configs });
        assert.ok(pri);
        assert.match(pri.sql, /WHEN N'Low' THEN 0 WHEN N'Normal' THEN 1 WHEN N'High' THEN 2 WHEN N'Urgent' THEN 3 ELSE -1 END/);
        const status = sortExprFor('ticketStatus', { configs });
        assert.ok(status);
        assert.match(status.sql, /WHEN N'Closed' THEN 6 ELSE -1/);
    });

    it('sorts the number by its digits and the assignee by full name; plain fields use the default rules', () => {
        // The stored number, as it is: wrapped in anything, the index that holds the list's order couldn't serve it.
        assert.equal(sortExprFor('ticketNumber', { configs })?.sql, '[t].[ticketNumberSort]');
        assert.match(sortExprFor('assignedTo', { configs })?.sql ?? '', /\[u\]\.\[fullName\]/);
        assert.equal(sortExprFor('organizationName', { configs }), null);
    });
});
