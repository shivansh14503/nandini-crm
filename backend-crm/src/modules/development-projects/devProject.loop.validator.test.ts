import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closeSchema, commentSchema, deploySchema, reasonSchema, sendVersionSchema, testVersionSchema } from './devProject.loop.validator.js';

const messages = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
    Object.fromEntries((result.error?.issues ?? []).map((i) => [i.path.join('.'), i.message]));

describe('development project version loop validators', () => {
    it('a version needs a comment and a TCP file', () => {
        const errors = messages(sendVersionSchema.safeParse({ comment: '  ', tcpFiles: [] }));
        assert.equal(errors.comment, 'Comment is required.');
        assert.equal(errors.tcpFiles, 'Upload the TCP file of this version.');
    });

    it('a version defaults to not final, de-duplicates ids and keeps long comments', () => {
        const parsed = sendVersionSchema.parse({ comment: 'x'.repeat(10_000), tcpFiles: ['f1', 'f1'], requirementIds: ['r1', 'r1'] });
        assert.equal(parsed.isFinal, false);
        assert.deepEqual(parsed.tcpFiles, ['f1']);
        assert.deepEqual(parsed.requirementIds, ['r1']);
        assert.deepEqual(parsed.screenshotFiles, []);
    });

    it('Issues found needs testing notes; Passed does not', () => {
        assert.equal(messages(testVersionSchema.safeParse({ result: 'Issues found' })).notes, 'Write what is wrong, so the developer can fix it.');
        assert.equal(testVersionSchema.safeParse({ result: 'Passed' }).success, true);
        assert.equal(messages(testVersionSchema.safeParse({ result: 'Maybe' })).result, 'Pick Passed or Issues found.');
    });

    it('messages, reasons and deployment', () => {
        assert.equal(messages(commentSchema.safeParse({ body: '' })).body, 'Message is required.');
        assert.equal(commentSchema.parse({ body: 'Which logo?' }).isQuestion, false);
        assert.equal(messages(reasonSchema.safeParse({ reason: ' ' })).reason, 'Reason is required.');
        assert.equal(deploySchema.parse({}).deployedOn, undefined);
        assert.equal(messages(deploySchema.safeParse({ deployedOn: '2026-02-30' })).deployedOn, 'Deployed On must be a valid date (YYYY-MM-DD).');
    });
});

describe('closeSchema', () => {
    const valid = {
        closureDate: '2027-01-15',
        finalCustomizationList: 'GST invoice format\nSales register export',
        finalRemarks: 'Customer is running V3.',
        userManualFiles: ['f1'],
        finalTcpFiles: ['f2'],
        finalSampleDataFiles: ['f3'],
    };

    it('takes a complete closing', () => {
        assert.equal(closeSchema.safeParse(valid).success, true);
    });

    it('asks for every field and file', () => {
        const result = closeSchema.safeParse({ closureDate: '', finalCustomizationList: ' ', finalRemarks: '' });
        assert.equal(result.success, false);
        const paths = new Set(result.error!.issues.map((i) => String(i.path[0])));
        for (const field of ['closureDate', 'finalCustomizationList', 'finalRemarks', 'userManualFiles', 'finalTcpFiles', 'finalSampleDataFiles']) {
            assert.ok(paths.has(field), field);
        }
    });

    it('names the missing file', () => {
        const result = closeSchema.safeParse({ ...valid, finalTcpFiles: [] });
        assert.equal(result.success, false);
        assert.equal(result.error!.issues[0].message, 'Upload the Final TCP.');
    });
});
