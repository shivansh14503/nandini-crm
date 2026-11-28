import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { documentAccessSql, documentSearchSql, DOCUMENT_LIST_TABLE, DOCUMENT_PILLS } from './document.listQuery.js';

describe('documentSearchSql', () => {
    it('matches an opportunity code by prefix only', () => {
        const sql = documentSearchSql('opp-0042');
        assert.ok(sql);
        assert.match(sql.sql, /\[d\]\.\[opportunityCode\] LIKE \?$/);
        assert.deepEqual(sql.values, ['OPP-0042%']);
    });

    it('otherwise looks in every shown column, people by username and full name, with wildcards escaped', () => {
        const sql = documentSearchSql('50%_off');
        assert.ok(sql);
        for (const c of ['documentNo', 'fileName', 'opportunityCode', 'opportunityLabel', 'organizationName', 'contact', 'assignedTo', 'assignedToName', 'createdBy', 'createdByName']) {
            assert.ok(sql.sql.includes(`[d].[${c}] LIKE`), c);
        }
        assert.ok(sql.values.every((v) => v === '%50[%][_]off%'));
    });
});

describe('documentAccessSql', () => {
    it('lets an Admin see everything', () => {
        assert.equal(documentAccessSql({ id: 1, username: 'admin', role: 'Admin' }).sql, '1 = 1');
    });
});

describe('DOCUMENT_LIST_TABLE', () => {
    it('is a derived table over the document, its opportunity and file (never the file bytes)', () => {
        assert.match(DOCUMENT_LIST_TABLE, /^\(SELECT/);
        assert.ok(DOCUMENT_LIST_TABLE.includes('o.createdBy AS oppCreatedBy'));
        assert.ok(!/f\.data\b/.test(DOCUMENT_LIST_TABLE));
        assert.deepEqual([...DOCUMENT_PILLS], ['my_documents', 'recent']);
    });
});
