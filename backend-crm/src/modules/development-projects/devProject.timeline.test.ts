import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DevProjectCommentDto, DevProjectVersionDto } from './devProject.mapper.js';
import { buildDevProjectTimeline, type TimelineAuditRow } from './devProject.timeline.js';

const audit = (id: number, at: string, action: string, changes: Record<string, unknown> | null = null, by = 'support'): TimelineAuditRow => ({ id: String(id), action, at: new Date(at), by, changes });
const move = (from: string, to: string, extra: Record<string, { from: unknown; to: unknown }> = {}) => ({ status: { from, to }, ...extra });
const file = (id: string) => ({ id, fileName: `${id}.tcp`, mimeType: 'application/octet-stream', sizeBytes: 10, url: `/api/files/${id}` });

const version: DevProjectVersionDto = {
    id: 'v1',
    versionNumber: 1,
    comment: 'First cut',
    isFinal: false,
    result: 'Issues found',
    testNotes: 'Totals wrong',
    testedBy: 'support',
    testedAt: '2027-01-03T10:00:00.000Z',
    testFiles: [file('shot')],
    deliveredRequirementIds: [],
    createdBy: 'dev',
    createdAt: '2027-01-02T10:00:00.000Z',
    tcpFiles: [file('tcp1')],
    screenshotFiles: [],
    documentFiles: [],
};
const comment: DevProjectCommentDto = {
    id: 'c1',
    body: 'Which ledger?',
    isQuestion: true,
    replyToId: '',
    answeredBy: '',
    answeredAt: '',
    createdBy: 'dev',
    createdAt: '2027-01-01T12:00:00.000Z',
} as DevProjectCommentDto;

describe('buildDevProjectTimeline', () => {
    it('lists every step newest first, with versions, tests and messages', () => {
        const entries = buildDevProjectTimeline(
            [audit(1, '2027-01-01T09:00:00.000Z', 'CREATE', { status: 'Project Created' }), audit(2, '2027-01-01T11:00:00.000Z', 'UPDATE', move('Project Created', 'Development Started'), 'dev')],
            [version],
            [comment],
        );
        assert.deepEqual(
            entries.map((e) => e.kind),
            ['tested', 'version_sent', 'message', 'started', 'created'],
        );
        const tested = entries[0];
        assert.equal(tested.result, 'Issues found');
        assert.equal(tested.text, 'Totals wrong');
        assert.deepEqual(tested.files.map((f) => f.id), ['shot']);
        assert.deepEqual(entries[1].files.map((f) => f.id), ['tcp1']);
        assert.equal(entries[2].isQuestion, true);
    });

    it('names each status move with its reason, day and files', () => {
        const at = '2027-01-05T10:00:00.000Z';
        const kinds = (changes: Record<string, unknown>) => buildDevProjectTimeline([audit(9, at, 'UPDATE', changes)], [], [])[0];
        assert.equal(kinds(move('Development Started', 'On Hold', { statusReason: { from: '', to: 'Customer away' } })).text, 'Customer away');
        assert.equal(kinds(move('On Hold', 'Development Started')).kind, 'resumed');
        assert.equal(kinds(move('Testing In Progress', 'Cancelled', { statusReason: { from: '', to: 'Dropped' } })).kind, 'cancelled');
        const deployed = kinds(move('Ready for Deployment', 'Deployed', { deployedOn: { from: '', to: '2027-01-05' } }));
        assert.equal(deployed.kind, 'deployed');
        assert.equal(deployed.day, '2027-01-05');
        const closed = kinds(
            move('Deployed', 'Project Closed', {
                closureDate: { from: '', to: '2027-01-06' },
                finalRemarks: { from: '', to: 'All good' },
                userManualFiles: { from: [], to: ['manual.pdf'] },
                finalTcpFiles: { from: [], to: ['final.tcp'] },
            }),
        );
        assert.equal(closed.kind, 'closed');
        assert.equal(closed.text, 'All good');
        assert.deepEqual(closed.fileNames, ['manual.pdf', 'final.tcp']);
        const reopened = kinds(move('Project Closed', 'Rework In Progress', { reopenReason: { from: '', to: 'Report wrong' } }));
        assert.equal(reopened.kind, 'reopened');
        assert.equal(reopened.text, 'Report wrong');
        assert.equal(kinds(move('Testing In Progress', 'Rework In Progress')).kind, 'status');
    });

    it('splits an edit into the developer change, requirement lines and other fields', () => {
        const entries = buildDevProjectTimeline(
            [
                audit(3, '2027-01-04T10:00:00.000Z', 'UPDATE', {
                    assignedTo: { from: 'old', to: 'dev' },
                    requirements: { from: ['A', 'B'], to: ['B', 'C'] },
                    expectedCloseDate: { from: '2027-01-10', to: '2027-01-20' },
                    balanceDue: { from: '10.00', to: '5.00' },
                    advanceAmount: { from: '', to: '5.00' },
                }),
            ],
            [],
            [],
        );
        assert.deepEqual(
            entries.map((e) => e.kind),
            ['edited', 'requirements', 'developer'],
        );
        assert.deepEqual(entries[0].fields, ['expectedCloseDate', 'advanceAmount']);
        assert.deepEqual(entries[1].added, ['C']);
        assert.deepEqual(entries[1].removed, ['A']);
        assert.equal(entries[2].from, 'old');
        assert.equal(entries[2].to, 'dev');
    });

    it('shows delete, restore and undo, and skips other audit actions', () => {
        const at = '2027-01-07T10:00:00.000Z';
        const entries = buildDevProjectTimeline(
            [audit(4, at, 'DELETE'), audit(5, at, 'RESTORE'), audit(6, at, 'REVERT', { tallyRelease: { from: 'a', to: 'b' } }), audit(7, at, 'EXPORT')],
            [],
            [],
        );
        assert.deepEqual(
            entries.map((e) => e.kind),
            ['undone', 'restored', 'deleted'],
        );
        assert.deepEqual(entries[0].fields, ['tallyRelease']);
    });
});
