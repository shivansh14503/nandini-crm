import { prisma } from '../../config/prisma.js';
import { clockAt, loadConfigs } from '../dashboards/screens/screen.context.js';
import { loadFacts } from './customer360.facts.js';
import { healthOf } from './customer360.health.js';
import type { Health360, HealthLevel } from './customer360.types.js';

/**
 * What a customer's health was: one row a customer and month (CustomerHealthMonth), written every night, so a month that is over
 * keeps the one of its last day. A month without a row (before there was a health, or nobody's customer then) says nothing.
 */

/** Rows written at once: SQL Server takes 2,100 parameters. */
const BATCH = 500;

export const monthOf = (day: string): string => day.slice(0, 7);

/** The month before the one of `day`: `2026-12-26` → `2026-11`. Pure. */
export function monthBefore(day: string): string {
    const [year, month] = [Number(day.slice(0, 4)), Number(day.slice(5, 7))];
    return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

/** What has to be written (pure): the customers without a row this month, and those whose health is another by now. */
export function changesOf(levels: ReadonlyMap<string, HealthLevel>, written: ReadonlyMap<string, string>): { fresh: { organizationId: string; level: HealthLevel }[]; moved: Map<HealthLevel, string[]> } {
    const all = [...levels].map(([organizationId, level]) => ({ organizationId, level }));
    const moved = all.filter(({ organizationId, level }) => written.has(organizationId) && written.get(organizationId) !== level);
    return { fresh: all.filter(({ organizationId }) => !written.has(organizationId)), moved: new Map([...Map.groupBy(moved, ({ level }) => level)].map(([level, rows]) => [level, rows.map(({ organizationId }) => organizationId)])) };
}

const batches = <T>(rows: readonly T[]): T[][] => Array.from({ length: Math.ceil(rows.length / BATCH) }, (_, i) => rows.slice(i * BATCH, (i + 1) * BATCH));

/** Writes down how every customer stands this month. The nightly job; running it again changes nothing. */
export async function rememberHealth(now = new Date()): Promise<{ customers: number; written: number }> {
    const clock = clockAt(now);
    const month = monthOf(clock.day);
    const [facts, rows] = await Promise.all([loadFacts(clock, await loadConfigs()), prisma.customerHealthMonth.findMany({ where: { month }, select: { organizationId: true, level: true } })]);
    const levels = new Map(facts.flatMap((one) => { const health = healthOf(one, clock.day); return health ? [[one.id, health.level] as const] : []; }));
    const { fresh, moved } = changesOf(levels, new Map(rows.map(({ organizationId, level }) => [organizationId, level])));
    for (const some of batches(fresh)) await prisma.customerHealthMonth.createMany({ data: some.map((row) => ({ ...row, month })) });
    for (const [level, ids] of moved) for (const some of batches(ids)) await prisma.customerHealthMonth.updateMany({ where: { month, organizationId: { in: some } }, data: { level } });
    return { customers: levels.size, written: fresh.length + [...moved.values()].flat().length };
}

/** What a customer was at the end of last month, when that is another than now; null when it is the same, or there is nothing to compare. */
export async function lastMonth(organizationId: string, level: HealthLevel, today: string): Promise<Health360['was']> {
    const month = monthBefore(today);
    const row = await prisma.customerHealthMonth.findUnique({ where: { organizationId_month: { organizationId, month } }, select: { level: true } });
    const was = row?.level as HealthLevel | undefined;
    return !was || was === 'new' || level === 'new' || was === level ? null : { level: was, month };
}
