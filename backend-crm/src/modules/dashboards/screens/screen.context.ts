import { z } from 'zod';
import { ENV } from '../../../config/env.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { cacheService } from '../../../services/cache.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { financialYearStartMonth } from '../../company-settings/companySettings.service.js';
import { formConfigService, type FormConfigsPayload } from '../../form-configs/formConfig.service.js';
import type { CrmModuleKey } from '../../form-configs/formConfig.defaults.js';
import type { PermissionModule } from '../../roles/permissions.js';
import { accessLevel, canDo, ownersFor } from '../../shared/accessControl.js';
import { col, inJsonList } from '../../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../../shared/listQuery/listQuery.js';
import { dayTextSql, utcOffsetMinutes } from '../../shared/listQuery/reportSql.js';
import { peopleSchema, periodSchema, usesFinancialYear, type Period } from '../dashboard.filters.js';
import { pickedOwners, viewerCacheKey } from '../dashboard.run.js';
import { screenPeriod, type ScreenPeriod } from './screen.period.js';
import type { DaysDto, ScreenKey } from './screen.types.js';

/**
 * What every dashboard screen starts from: who asks, whose records, over which days, and when. A screen reads its body,
 * checks what the role lists and who may be picked, and only then looks in the cache (`cachedScreen`), so nobody is
 * answered from a cache they may not read.
 */

export const DEFAULT_PERIOD: Period = { preset: 'this_month' };

/** The body of a screen that covers a period. */
export const screenSchema = z.object({
    /** Whose records; default everyone's the viewer can see. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default(DEFAULT_PERIOD),
});

/** The body of a screen that shows how things stand now. */
export const nowScreenSchema = screenSchema.pick({ people: true });

/** The clock of one run: every part of a screen is counted against the same moment. */
export interface Clock {
    now: Date;
    timeZone: string;
    /** The business day of `now`. */
    day: string;
}

export function clockAt(now: Date): Clock {
    const timeZone = ENV.BUSINESS_TIMEZONE;
    return { now, timeZone, day: zonedDayOf(now, timeZone) };
}

/** Whose records, for whom, and when: what the loaders of a screen's parts take. */
export interface Asked {
    user: AuthUser;
    clock: Clock;
    /** Usernames the page is narrowed to; null = everyone the viewer can see. */
    owners: string[] | null;
}

/** The people picked on the page. 403 for a person the viewer may not pick. */
export const askedBy = (user: AuthUser, people: z.infer<typeof peopleSchema>, now: Date): Asked => ({ user, clock: clockAt(now), owners: pickedOwners(people, user) });

/** The period picked on the page; `firstDay` is where "all time" starts. */
export async function askedPeriod(period: Period, clock: Clock, firstDay: string | null = null): Promise<ScreenPeriod> {
    return screenPeriod(period, clock.day, usesFinancialYear(period.preset) ? await financialYearStartMonth() : 1, firstDay);
}

/** Refuses a role that lists none of `modules`: the screen's tab isn't shown to it either. */
export function assertLists(user: AuthUser, ...modules: PermissionModule[]): void {
    if (!modules.some((module) => canDo(user, module, 'list'))) throw HttpError.forbidden('Your role doesn’t show the records of this dashboard.');
}

/**
 * Whose records of a module the viewer sees in full: a figure about one person is shown only for them. Of anyone else the
 * viewer may still see a record or two (one they created themselves), and a count of those would read as that person's
 * whole work.
 */
export function seesWorkOf(user: AuthUser, module: PermissionModule): (username: string) => boolean {
    const owners = ownersFor(user, accessLevel(user, module, 'list'));
    if (owners === null) return () => true;
    const seen = new Set(owners.map((name) => name.trim().toLowerCase()));
    return (username) => seen.has(username.trim().toLowerCase());
}

/** How long a screen is reused: how things stand now ages faster than a period's figures. Every record write drops it sooner. */
export const SCREEN_CACHE_SECONDS: Readonly<Record<ScreenKey, number>> = { today: 60, sales: 120, support: 60, team: 120, renewals: 120 };

/** One user's screen, from the cache or counted now. `extra` is what else it was asked for (the period's days). */
export function cachedScreen<T>(screen: ScreenKey, asked: Asked, extra: unknown, load: () => Promise<T>): Promise<T> {
    return cacheService.getOrSetGuarded(viewerCacheKey(`screen:${screen}`, asked.user, [asked.clock.day, asked.owners, extra]), SCREEN_CACHE_SECONDS[screen], load);
}

// ── SQL pieces ───────────────────────────────────────────────────────────────

/** The records of `alias` the viewer lists and the page is narrowed to. Tickets have their own rule (helpdesk teams). */
export function seenSql({ user, owners }: Asked, module: PermissionModule, alias: string): Prisma.Sql {
    return Prisma.sql`${accessScopeSql(user, module, alias, 'list')} AND ${ownersSql(owners, alias)}`;
}

export const ownersSql = (owners: string[] | null, alias: string): Prisma.Sql => (owners ? inJsonList(col(alias, 'assignedTo'), owners) : Prisma.sql`1 = 1`);

/** A moment that falls on one of `days` (business days). Seeks an index on the column. */
export const onDaysSql = (moment: Prisma.Sql, days: DaysDto, { timeZone }: Clock): Prisma.Sql =>
    Prisma.sql`${moment} >= ${zonedStartOfDay(days.from, timeZone)} AND ${moment} < ${zonedStartOfDay(addDays(days.to, 1), timeZone)}`;

/** The business day (`YYYY-MM-DD`) of a moment. */
export const dayOfSql = (moment: Prisma.Sql, { timeZone }: Clock): Prisma.Sql => dayTextSql(moment, 'timestamp', utcOffsetMinutes(timeZone));

// ── Dropdowns ────────────────────────────────────────────────────────────────

export type Configs = FormConfigsPayload;

/** The admin's forms and dropdowns, removed options included (records may still hold them). */
export const loadConfigs = (): Promise<Configs> => formConfigService.getAllConfigs(true);

/** The options of a form field's dropdown, in the admin's order. */
export function optionsOf(configs: Configs, module: CrmModuleKey, fieldKey: string) {
    const key = configs.fieldsByModule[module].find((field) => field.fieldKey === fieldKey)?.dropdownCategoryKey;
    return configs.categories.find((category) => category.key === key)?.options ?? [];
}

/** What a stored dropdown value is called now; the value itself when its option is gone. */
export function labelsOf(configs: Configs, module: CrmModuleKey, fieldKey: string): (value: string | null | undefined) => string {
    const labels = new Map(optionsOf(configs, module, fieldKey).map((option) => [option.value.trim().toLowerCase(), option.label]));
    return (value) => labels.get((value ?? '').trim().toLowerCase()) ?? (value ?? '').trim();
}
