import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { activityPillSql, activityPills, activitySearchSql, activitySortExprFor, activityWindowField } from './activity.listQuery.js';

const user: AuthUser = { id: 2, username: 'palak', role: 'Sales Executive' };
const TZ = 'Asia/Kolkata';
const configs = {
    fieldsByModule: { activities: [] },
    categories: [
        {
            key: 'shared_followup_type',
            options: [
                { value: 'Call', label: 'Call', isActive: true, sortOrder: 1 },
                { value: 'Meeting', label: 'Meeting', isActive: true, sortOrder: 2 },
                { value: 'Email', label: 'Email', isActive: false, sortOrder: 3 },
                { value: 'Note', label: 'Note', isActive: true, sortOrder: 4 },
            ],
        },
    ],
} as unknown as FormConfigsPayload;

describe('activity list pills', () => {
    it('has the fixed pills, then one per active Followup Type option', () => {
        assert.deepEqual(activityPills({ configs }), ['mine', 'today', 'overdue', 'next7', 'type:Call', 'type:Meeting', 'type:Note']);
    });

    it('My Activities is the owner', () => {
        const sql = activityPillSql('mine', user, '2026-11-29', TZ)!;
        assert.equal(sql.sql, '[a].[assignedTo] = ?');
        assert.deepEqual(sql.values, ['palak']);
    });

    it('Today: not a note; an all-day activity spanning today, or a timed one starting today (business clock)', () => {
        const sql = activityPillSql('today', user, '2026-11-29', TZ)!;
        assert.match(sql.sql, /\[a\]\.\[followupType\] <> \?/);
        assert.match(sql.sql, /\[a\]\.\[allDay\] = 1/);
        assert.match(sql.sql, /\[a\]\.\[allDay\] = 0 AND \[a\]\.\[startAt\] >= \? AND \[a\]\.\[startAt\] < \?/);
        const dates = sql.values.filter((v): v is Date => v instanceof Date).map((d) => d.toISOString());
        // Midnight in Kolkata is 18:30 UTC the day before.
        assert.ok(dates.includes('2026-11-28T18:30:00.000Z'));
        assert.ok(dates.includes('2026-11-29T18:30:00.000Z'));
    });

    it('Overdue: planned, not a note, its end (else start) already past', () => {
        const now = new Date('2026-11-29T10:00:00Z');
        const sql = activityPillSql('overdue', user, '2026-11-29', TZ, now)!;
        assert.match(sql.sql, /\[a\]\.\[status\] = \? AND \[a\]\.\[followupType\] <> \? AND ISNULL\(\[a\]\.\[endAt\], \[a\]\.\[startAt\]\) < \?/);
        assert.deepEqual(sql.values, ['Planned', 'Note', now]);
    });

    it('Next 7 days: planned, not a note, starting within 7 × 24 h', () => {
        const now = new Date('2026-11-29T10:00:00Z');
        const sql = activityPillSql('next7', user, '2026-11-29', TZ, now)!;
        assert.deepEqual(sql.values.slice(-2), [now, new Date('2026-12-06T10:00:00Z')]);
    });

    it('a type pill is that Followup Type; an unknown pill is none', () => {
        assert.deepEqual(activityPillSql('type:Call', user, '2026-11-29', TZ)?.values, ['Call']);
        assert.equal(activityPillSql('nope', user, '2026-11-29', TZ), null);
    });
});

describe('activity list window', () => {
    it('keeps activities overlapping the days and notes written in them', () => {
        const field = activityWindowField();
        const sql = field.match({ op: 'between', value: '2026-10-30', value2: '2027-01-28' }, { today: '2026-11-29', timeZone: TZ })!;
        assert.match(sql.sql, /\[a\]\.\[startAt\] < \?/);
        assert.match(sql.sql, /\(\[a\]\.\[endAt\] > \? OR \[a\]\.\[startAt\] >= \?\)/);
        assert.match(sql.sql, /\[a\]\.\[followupType\] = \? AND \[a\]\.\[createdAt\] >= \? AND \[a\]\.\[createdAt\] < \?/);
        const dates = sql.values.filter((v): v is Date => v instanceof Date).map((d) => d.toISOString());
        assert.ok(dates.includes('2026-10-29T18:30:00.000Z'));
        assert.ok(dates.includes('2027-01-28T18:30:00.000Z'));
        assert.equal(field.match({ op: 'between' }, { today: '2026-11-29', timeZone: TZ }), null);
    });
});

describe('activity list search and sort', () => {
    it('searches the text columns, the owner\'s name and the attendees', () => {
        const sql = activitySearchSql('ravi')!;
        assert.match(sql.sql, /\[a\]\.\[remarks\] LIKE \?/);
        assert.match(sql.sql, /\[dbo\]\.\[ActivityAttendee\]/);
        assert.match(sql.sql, /\[u\]\.\[fullName\] LIKE \?/);
        assert.equal(activitySearchSql('   '), null);
    });

    it('sorts Start by its time (a note by when it was written) and people by full name', () => {
        assert.equal(activitySortExprFor('startAt', { configs })?.sql, 'ISNULL([a].[startAt], [a].[createdAt])');
        assert.match(activitySortExprFor('assignedTo', { configs })?.sql ?? '', /\[u\]\.\[fullName\]/);
        assert.match(activitySortExprFor('attendees', { configs })?.sql ?? '', /COUNT\(\*\)/);
        assert.equal(activitySortExprFor('subject', { configs }), null);
    });
});
