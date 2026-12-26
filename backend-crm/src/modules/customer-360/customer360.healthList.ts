import type { Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { TableCell, XlsxColumn } from '../../utils/xlsxWriter.js';
import { clockAt, loadConfigs } from '../dashboards/screens/screen.context.js';
import { loadPeople, type People } from '../dashboards/screens/screen.people.js';
import { exportHeaders, MAX_FILE_EXPORT_ROWS, sendTabularFile } from '../exports/listExportFile.js';
import { noteListExport } from '../security-alerts/securityAlert.signals.js';
import { assertPermission, canAccessRecord, canDo } from '../shared/accessControl.js';
import { exportLimitFor } from '../shared/listQuery/listEngine.js';
import { ENDS_SOON_DAYS, yearlyOf, type JudgedContract } from './customer360.contracts.js';
import { everyCustomer, type CustomerFacts } from './customer360.facts.js';
import { healthOf, reasonDto, type Health } from './customer360.health.js';
import { monthOf } from './customer360.history.js';
import { HEALTH_LEVELS, HEALTH_REASONS, HEALTH_VIEWS, type CustomerHealthDto, type CustomerHealthRow, type HealthLevel, type HealthView, type Person360 } from './customer360.types.js';

/**
 * Sales › Organizations › Customer Health (CRM-718): who needs us, and why. The customers are those of the viewer's organization
 * list; the verdict is the same for everybody, the amounts and the contracts are of those their role opens.
 */

const FIRST_ROWS = 10;
const MOST_ROWS = 100;
const MONTHS = 6;

const filterSchema = z.object({
    level: z.enum(HEALTH_VIEWS).default('attention'),
    why: z.enum(HEALTH_REASONS).optional(),
    /** Username of an owner. */
    owner: z.string().trim().min(1).max(50).optional(),
});
const listSchema = filterSchema.extend({ offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(MOST_ROWS).default(FIRST_ROWS) });
type Filter = z.infer<typeof filterSchema>;

/** A customer with its health and the contracts the viewer may open; `owner` is the first of its owners, in lower case. */
export interface JudgedCustomer {
    facts: CustomerFacts;
    health: Health;
    contracts: readonly JudgedContract[];
    owner: string | null;
    yearly: number;
}

/** What the viewer's role shows of the customers. */
interface Shown {
    money: boolean;
    contracts: boolean;
    tickets: boolean;
}

// ── Pure ─────────────────────────────────────────────────────────────────────

const LEVEL_ORDER = new Map(HEALTH_LEVELS.map((level, i) => [level, i]));

/** Who needs us most: At risk before Watch, by how many serious reasons, then by what they are worth. */
export const byNeed = (a: JudgedCustomer, b: JudgedCustomer): number => {
    const serious = ({ health }: JudgedCustomer) => health.reasons.filter((reason) => reason.serious).length;
    return LEVEL_ORDER.get(a.health.level)! - LEVEL_ORDER.get(b.health.level)! || serious(b) - serious(a) || b.yearly - a.yearly || a.facts.name.localeCompare(b.facts.name) || a.facts.id.localeCompare(b.facts.id);
};

const needsUs = ({ health: { level } }: JudgedCustomer) => level === 'risk' || level === 'watch';
const isOf = ({ level, why }: Filter) => (customer: JudgedCustomer) => (level === 'attention' ? needsUs(customer) : customer.health.level === level) && (!why || customer.health.reasons.some(({ kind }) => kind === why));

export function countsOf(customers: readonly JudgedCustomer[]): Record<HealthView, number> {
    const count = (level: HealthLevel) => customers.filter(({ health }) => health.level === level).length;
    return { attention: customers.filter(needsUs).length, risk: count('risk'), watch: count('watch'), good: count('good'), new: count('new') };
}

/** How many customers have which reason, the most common first. */
export const whyOf = (customers: readonly JudgedCustomer[]): CustomerHealthDto['why'] =>
    HEALTH_REASONS.map((kind) => ({ kind, count: customers.filter(({ health }) => health.reasons.some((reason) => reason.kind === kind)).length }))
        .filter(({ count }) => count > 0)
        .sort((a, b) => b.count - a.count);

/** The month `count` after the one of `month`: `2026-12` + 1 → `2027-01`. */
function monthAfter(month: string, count: number): string {
    const [year, index] = [Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + count];
    return `${year + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The contracts that end from `today` on, in this month and the next five, and that no other one carries on. */
export function endingMonths(contracts: readonly JudgedContract[], today: string): NonNullable<CustomerHealthDto['months']> {
    const ending = Map.groupBy(
        contracts.filter(({ renewed, to }) => !renewed && to !== null && to >= today),
        ({ to }) => monthOf(to!),
    );
    return Array.from({ length: MONTHS }, (_, i) => {
        const month = monthAfter(monthOf(today), i);
        const its = ending.get(month) ?? [];
        const quoted = its.filter((contract) => contract.quoted).length;
        return { month, quoted, open: its.length - quoted };
    });
}

function endingSoon(contracts: readonly JudgedContract[]): NonNullable<CustomerHealthDto['ending']> {
    const soon = contracts.filter(({ renewed, state, daysLeft }) => !renewed && state !== 'ended' && daysLeft !== null && daysLeft <= ENDS_SOON_DAYS);
    return { count: soon.length, notQuoted: soon.filter(({ quoted }) => !quoted).length };
}

/** The contract that ended, or ends, first and that no other one carries on. */
export function nextEndOf(contracts: readonly JudgedContract[]): CustomerHealthRow['nextEnd'] {
    const [first] = contracts.filter(({ renewed, to }) => !renewed && to !== null).sort((a, b) => a.to!.localeCompare(b.to!));
    return first ? { day: first.to!, daysLeft: first.daysLeft! } : null;
}

// ── What a viewer sees ───────────────────────────────────────────────────────

/** The customers of the viewer's organization list, who needs us most first, and what their role shows of them. 403 without that list. */
async function read(viewer: AuthUser, now: Date): Promise<{ customers: JudgedCustomer[]; shown: Shown; people: People; at: Date; day: string }> {
    assertPermission(viewer, 'organizations', 'list');
    const clock = clockAt(now);
    const { facts, at } = await everyCustomer(clock, await loadConfigs());
    const listed = facts.filter((one) => canAccessRecord(viewer, one, 'organizations', 'list'));
    const people = await loadPeople(listed.map(({ assignedTo }) => assignedTo), clock.day);
    const shown = { contracts: canDo(viewer, 'contracts', 'view'), tickets: canDo(viewer, 'tickets', 'view'), money: canDo(viewer, 'contracts', 'view') && canDo(viewer, 'opportunities', 'view') };
    const customers = listed.flatMap((one): JudgedCustomer[] => {
        const health = healthOf(one, clock.day);
        if (!health) return [];
        const contracts = one.contracts.filter((contract) => canAccessRecord(viewer, contract, 'contracts'));
        return [{ facts: one, health, contracts, owner: people.ownerOf(one.assignedTo)?.username.toLowerCase() ?? null, yearly: shown.money ? yearlyOf(contracts.filter(({ state }) => state !== 'upcoming')) : 0 }];
    });
    return { customers: customers.sort(byNeed), shown, people, at, day: clock.day };
}

const ownedBy = (customers: readonly JudgedCustomer[], owner: string | undefined) => (owner ? customers.filter((customer) => customer.owner === owner.toLowerCase()) : customers);

const rowOf = ({ facts, health, contracts, yearly }: JudgedCustomer, shown: Shown, people: People, viewer: AuthUser): CustomerHealthRow => ({
    id: facts.id,
    name: facts.name,
    level: health.level,
    reasons: health.reasons.map((reason) => reasonDto(reason, viewer)),
    yearly: shown.money && contracts.length ? yearly : null,
    nextEnd: nextEndOf(contracts),
    tickets: shown.tickets ? facts.tickets : null,
    talk: facts.talk,
    owner: people.ownerOf(facts.assignedTo),
});

/** GET /api/customer-360/health. */
export async function customerHealth(query: unknown, viewer: AuthUser, now = new Date()): Promise<CustomerHealthDto> {
    const { offset, limit, ...filter } = listSchema.parse(query ?? {});
    const { customers, shown, people, at, day } = await read(viewer, now);
    const theirs = ownedBy(customers, filter.owner);
    const contracts = theirs.flatMap((customer) => customer.contracts);
    const found = theirs.filter(isOf(filter));
    const needy = Map.groupBy(customers.filter(needsUs), ({ owner }) => owner);
    const known = new Map(customers.flatMap(({ facts, owner }): [string, Person360][] => (owner === null ? [] : [[owner, people.ownerOf(facts.assignedTo)!]])));
    return {
        asOf: at.toISOString(),
        day,
        total: theirs.length,
        counts: countsOf(theirs),
        atRisk: shown.money ? theirs.filter(({ health }) => health.level === 'risk').reduce((sum, { yearly }) => sum + yearly, 0) : null,
        ending: shown.contracts ? endingSoon(contracts) : null,
        quiet: theirs.filter(({ health }) => health.reasons.some(({ kind }) => kind === 'quiet')).length,
        months: shown.contracts ? endingMonths(contracts, day) : null,
        why: whyOf(theirs.filter(needsUs)),
        owners: [...needy].map(([owner, its]) => ({ person: owner === null ? null : known.get(owner)!, count: its.length })).sort((a, b) => b.count - a.count || (a.person?.name ?? '').localeCompare(b.person?.name ?? '')),
        people: [...known.values()].sort((a, b) => a.name.localeCompare(b.name)),
        rows: found.slice(offset, offset + limit).map((customer) => rowOf(customer, shown, people, viewer)),
        found: found.length,
        can: { export: canDo(viewer, 'organizations', 'export') },
    };
}

// ── Export ───────────────────────────────────────────────────────────────────

const LEVEL_NAMES: Record<HealthLevel, string> = { risk: 'At risk', watch: 'Watch', good: 'Good', new: 'New' };

function healthTable(rows: readonly CustomerHealthRow[], shown: Shown): { columns: XlsxColumn[]; cells: TableCell[][] } {
    const columns: XlsxColumn[] = [
        { header: 'Customer', width: 36 },
        { header: 'Health', width: 12 },
        { header: 'Why', width: 60 },
        ...(shown.money ? [{ header: 'A year', width: 14, amount: true }] : []),
        ...(shown.contracts ? [{ header: 'Next end', width: 12 }] : []),
        ...(shown.tickets ? [{ header: 'Open tickets', width: 12 }, { header: 'Late tickets', width: 12 }] : []),
        { header: 'Last talk', width: 12 },
        { header: 'Owner', width: 26 },
    ];
    const cells = rows.map(({ name, level, reasons, yearly, nextEnd, tickets, talk, owner }): TableCell[] => [
        name,
        LEVEL_NAMES[level],
        reasons.map(({ text }) => text).join('\n'),
        ...(shown.money ? [yearly ?? ''] : []),
        ...(shown.contracts ? [nextEnd?.day ?? ''] : []),
        ...(tickets ? [tickets.open, tickets.late] : []),
        talk ?? '',
        owner?.name ?? '',
    ]);
    return { columns, cells };
}

/** GET /api/customer-360/health/export: the list as filtered, as an Excel file, audited like a list's export. */
export async function exportCustomerHealth(res: Response, query: unknown, viewer: AuthUser, now = new Date()): Promise<void> {
    if (!canDo(viewer, 'organizations', 'export')) throw HttpError.forbidden('Your role can’t export organizations. Ask an admin.');
    const filter = filterSchema.parse(query ?? {});
    const { customers, shown, people } = await read(viewer, now);
    const found = ownedBy(customers, filter.owner).filter(isOf(filter));
    const { limit, roleLimited } = exportLimitFor(viewer, MAX_FILE_EXPORT_ROWS);
    const { columns, cells } = healthTable(found.slice(0, limit).map((customer) => rowOf(customer, shown, people, viewer)), shown);
    const limitedBy = found.length <= limit ? null : roleLimited ? 'role' : 'system';
    const rows = await sendTabularFile(res, {
        format: 'xlsx',
        stem: 'Customer health',
        columns,
        batches: (async function* () {
            yield cells;
        })(),
        headers: exportHeaders({ total: found.length, limitedBy }),
    });
    void noteListExport({ username: viewer.username, module: 'organizations', rows, total: found.length, truncated: limitedBy !== null, selection: 'view', format: 'xlsx', limitedBy });
}
