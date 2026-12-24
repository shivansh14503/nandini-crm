import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { conditionRecord } from './conditionFields.js';

describe('conditionRecord', () => {
    const read = (record: Record<string, unknown>) => conditionRecord(record, 'asha', new Date('2026-12-24T10:00:00Z'));

    it('reads a field as the lists filter it: a meeting by its name, people by name and email, a checklist by its lines', () => {
        const record = read({
            videoMeeting: 'meet',
            attendees: [{ kind: 'user', username: 'ravi', name: 'Ravi Kumar', email: 'ravi@crm.example' }, { kind: 'contact', name: 'Kiran' }],
            requirements: [{ id: 'r1', text: 'Print GST 5%', status: 'Open' }],
        });
        assert.deepEqual([record.videoMeeting, record.attendees, record.requirements], ['Google Meet', ['Ravi Kumar', 'ravi@crm.example', 'Kiran'], ['Print GST 5%']]);
    });

    it('leaves the others alone, and what isn’t there', () => {
        const record = read({ videoMeeting: '', status: 'Planned', createdAt: '2026-12-22T10:00:00Z' });
        assert.deepEqual([record.videoMeeting, record.status, record.ageDays, 'attendees' in record], ['', 'Planned', 2, false]);
    });
});
