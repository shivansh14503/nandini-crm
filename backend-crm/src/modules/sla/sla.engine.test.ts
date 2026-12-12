import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import type { ConditionField } from '../conditions/core/conditions.js';
import type { TicketDto } from '../tickets/ticket.mapper.js';
import { SLA_CONTRACT_TYPE_FIELD } from './sla.constants.js';
import { toTicketSlaDto } from './sla.dto.js';
import { applyTicketSla, type TicketSlaRow } from './sla.engine.js';
import type { SlaPolicyDef } from './sla.policies.js';

/** 2026-12-07 is a Monday. Business hours: Monday to Saturday 09:00–19:00 IST. */
const ist = (wall: string) => new Date(`${wall}:00+05:30`);
const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set() };

const fields: ConditionField[] = [
    { key: 'ticketPriority', label: 'Ticket Priority', kind: 'options', options: [{ value: 'Urgent', label: 'Urgent' }, { value: 'Normal', label: 'Normal' }] },
    { key: SLA_CONTRACT_TYPE_FIELD, label: 'Contract Type', kind: 'options', options: [{ value: 'AMC', label: 'AMC' }] },
];

const policy = (id: string, over: Partial<SlaPolicyDef> = {}): SlaPolicyDef => ({
    id,
    name: id,
    description: null,
    isActive: true,
    conditions: { match: 'all', conditions: [] },
    firstResponseMinutes: 60,
    resolutionMinutes: 480,
    pauseStatuses: ['Pending Customer'],
    escalateTo: null,
    escalatePriority: null,
    ...over,
});

const urgent = policy('urgent', { firstResponseMinutes: 15, resolutionMinutes: 120, conditions: { match: 'all', conditions: [{ field: 'ticketPriority', op: 'in', values: ['Urgent'] }] } });
const amc = policy('amc', { firstResponseMinutes: 30, conditions: { match: 'all', conditions: [{ field: SLA_CONTRACT_TYPE_FIELD, op: 'in', values: ['AMC'] }] } });
const standard = policy('standard');

function fakeDb(contractTypes: string[] = []) {
    const rows = new Map<string, TicketSlaRow>();
    const db = {
        ticketSla: {
            findUnique: async ({ where }: { where: { ticketId: string } }) => rows.get(where.ticketId) ?? null,
            create: async ({ data }: { data: Partial<TicketSlaRow> & { ticketId: string } }) => {
                rows.set(data.ticketId, { responseWarnedAt: null, responseBreachedAt: null, resolveWarnedAt: null, resolveBreachedAt: null, escalatedAt: null, updatedAt: new Date(), ...data } as TicketSlaRow);
            },
            update: async ({ where, data }: { where: { ticketId: string }; data: Partial<TicketSlaRow> }) => {
                rows.set(where.ticketId, { ...(rows.get(where.ticketId) as TicketSlaRow), ...data });
            },
            delete: async ({ where }: { where: { ticketId: string } }) => {
                rows.delete(where.ticketId);
            },
        },
        contract: { findMany: async () => [{ contractTypeJson: JSON.stringify(contractTypes) }] },
    };
    return { db: db as unknown as TransactionClient, rows };
}

const ticket = (over: Partial<TicketDto> = {}) => ({ id: 't1', ticketStatus: 'New', ticketPriority: 'Normal', organizationId: 'o1', createdBy: 'asha', customFields: {}, ...over }) as TicketDto;
const deps = (policies: SlaPolicyDef[]) => ({ policies, fields, calendar: async () => calendar });

describe('applyTicketSla', () => {
    it('gives the ticket the first policy it meets, in order', async () => {
        const { db, rows } = fakeDb();
        await applyTicketSla(db, ticket({ ticketPriority: 'Urgent' }), ist('2026-12-07T10:00'), deps([urgent, standard]));
        assert.equal(rows.get('t1')?.policyId, 'urgent');
        assert.equal(rows.get('t1')?.responseDueAt?.toISOString(), ist('2026-12-07T10:15').toISOString());
        assert.equal(rows.get('t1')?.nextCheckAt?.toISOString(), ist('2026-12-07T10:11').toISOString());
    });

    it('reads the Contract Type of the organization’s running contracts', async () => {
        const withAmc = fakeDb(['AMC']);
        await applyTicketSla(withAmc.db, ticket(), ist('2026-12-07T10:00'), deps([amc, standard]));
        assert.equal(withAmc.rows.get('t1')?.policyId, 'amc');
        const without = fakeDb([]);
        await applyTicketSla(without.db, ticket(), ist('2026-12-07T10:00'), deps([amc, standard]));
        assert.equal(without.rows.get('t1')?.policyId, 'standard');
    });

    it('keeps the clock’s start when another policy takes over, and removes the timer when none does', async () => {
        const { db, rows } = fakeDb();
        await applyTicketSla(db, ticket(), ist('2026-12-07T10:00'), deps([urgent, standard]));
        await applyTicketSla(db, ticket({ ticketPriority: 'Urgent', ticketStatus: 'In Progress' }), ist('2026-12-07T10:30'), deps([urgent, standard]));
        const row = rows.get('t1') as TicketSlaRow;
        assert.equal(row.policyId, 'urgent');
        assert.equal(row.startedAt.toISOString(), ist('2026-12-07T10:00').toISOString());
        assert.equal(row.resolveDueAt?.toISOString(), ist('2026-12-07T12:00').toISOString());
        await applyTicketSla(db, ticket({ ticketStatus: 'In Progress' }), ist('2026-12-07T11:00'), deps([urgent]));
        assert.equal(rows.has('t1'), false);
    });

    it('stops at Resolved, and shows the timer as met', async () => {
        const { db, rows } = fakeDb();
        await applyTicketSla(db, ticket(), ist('2026-12-07T10:00'), deps([standard]));
        await applyTicketSla(db, ticket({ ticketStatus: 'Resolved' }), ist('2026-12-07T10:30'), deps([standard]));
        const dto = toTicketSlaDto(rows.get('t1') as TicketSlaRow, ist('2026-12-09T10:00'));
        assert.equal(dto.state, 'met');
        assert.equal(dto.response?.state, 'met');
        assert.equal(dto.resolve?.doneAt, ist('2026-12-07T10:30').toISOString());
        assert.equal(rows.get('t1')?.nextCheckAt, null);
    });

    it('shows the worst clock: a missed first response is breached', async () => {
        const { db, rows } = fakeDb();
        await applyTicketSla(db, ticket(), ist('2026-12-07T10:00'), deps([standard]));
        const dto = toTicketSlaDto(rows.get('t1') as TicketSlaRow, ist('2026-12-07T11:30'));
        assert.equal(dto.response?.state, 'breached');
        assert.equal(dto.resolve?.state, 'running');
        assert.equal(dto.state, 'breached');
    });
});

describe('SLA report', () => {
    it('counts each clock as met, breached or open, per policy and team', async () => {
        const { summarizeSla } = await import('./sla.report.js');
        const a = fakeDb();
        const b = fakeDb();
        await applyTicketSla(a.db, ticket({ id: 'a' }), ist('2026-12-07T10:00'), deps([standard]));
        await applyTicketSla(a.db, ticket({ id: 'a', ticketStatus: 'Resolved' }), ist('2026-12-07T10:30'), deps([standard]));
        await applyTicketSla(b.db, ticket({ id: 'b' }), ist('2026-12-07T10:00'), deps([standard]));
        const rows = [
            { ...(a.rows.get('a') as TicketSlaRow), teamKey: '1', teamName: 'Desk' },
            { ...(b.rows.get('b') as TicketSlaRow), teamKey: 'none', teamName: 'No helpdesk team' },
        ];
        const report = summarizeSla(rows, ist('2026-12-07T12:00'));
        assert.equal(report.total.tickets, 2);
        assert.deepEqual(report.total.response, { met: 1, breached: 1, open: 0 });
        assert.deepEqual(report.total.resolve, { met: 1, breached: 0, open: 1 });
        assert.equal(report.total.metPercent, 66.7);
        assert.equal(report.byPolicy.length, 1);
        assert.deepEqual(report.byTeam.map((r) => r.label).sort(), ['Desk', 'No helpdesk team']);
    });
});
