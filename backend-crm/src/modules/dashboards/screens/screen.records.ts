import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { canDo } from '../../shared/accessControl.js';
import { RENEWALS_SETS } from './renewals.screen.js';
import { SALES_SETS } from './sales.screen.js';
import { askedBy, askedPeriod, assertLists, lookedUp, type Asked } from './screen.context.js';
import { OVERDUE_SET } from './screen.overdue.js';
import { ALL_TIME } from './screen.period.js';
import { recordsSchema, type RecordSet } from './screen.sets.js';
import type { DaysDto, RecordListDto, RecordSetKey, RecordsDto } from './screen.types.js';
import { SUPPORT_SETS } from './support.screen.js';
import { TEAM_SETS } from './team.screen.js';

/** The records behind the numbers of every screen (`POST /records`), each set where its number is counted. */
const SETS: Readonly<Record<RecordSetKey, RecordSet>> = { ...SALES_SETS, ...SUPPORT_SETS, ...TEAM_SETS, ...RENEWALS_SETS, 'overdue-work': OVERDUE_SET };

/** The pressed days in either order; one of them alone is that day. */
function pressedDays(from: string | null | undefined, to: string | null | undefined): DaysDto | null {
    const [first, last] = [from ?? to, to ?? from];
    if (!first || !last) return null;
    return first <= last ? { from: first, to: last } : { from: last, to: first };
}

/**
 * One page of the records a number counts, under the same people, period and conditions, narrowed to what was pressed. 403
 * for a role that lists none of the set's modules, or a person the viewer may not pick; 400 for a field its records don't
 * have.
 */
export async function loadRecords(body: unknown, user: AuthUser, now = new Date()): Promise<RecordsDto> {
    const input = recordsSchema.parse(body ?? {});
    const set = SETS[input.set];
    assertLists(user, ...set.modules);
    const unknown = input.where.find(({ field }) => !set.fields.includes(field));
    if (unknown) throw HttpError.badRequest(`These records can’t be narrowed by ${unknown.field}.`);
    const asked = await lookedUp(await askedBy(user, input.people, now, { records: input.records, modules: set.modules }));
    const period = input.period.preset === 'all' ? ALL_TIME : await askedPeriod(input.period, asked.clock);
    const { page, limit, where } = input;
    const { count, amount, rows } = await set.list({ ...asked, period, days: pressedDays(input.from, input.to), where, page, limit });
    return { asOf: now.toISOString(), count, amount, money: set.money, page, limit, rows };
}

/** The first rows of a set, and how much it holds in all; null when the viewer's role lists none of its modules. */
export async function firstOf(key: RecordSetKey, asked: Asked, limit: number): Promise<RecordListDto | null> {
    const set = SETS[key];
    if (!set.modules.some((module) => canDo(asked.user, module, 'list'))) return null;
    return set.list({ ...asked, period: ALL_TIME, days: null, where: [], page: 1, limit });
}
