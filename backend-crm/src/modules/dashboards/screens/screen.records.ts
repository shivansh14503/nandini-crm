import type { AuthUser } from '../../../types/user.types.js';
import { RENEWALS_SETS } from './renewals.screen.js';
import { SALES_SETS } from './sales.screen.js';
import { askedBy, askedPeriod, assertLists } from './screen.context.js';
import { OVERDUE_SET } from './screen.overdue.js';
import { recordsSchema, type RecordSet } from './screen.sets.js';
import type { DaysDto, RecordSetKey, RecordsDto } from './screen.types.js';
import { SUPPORT_SETS } from './support.screen.js';
import { TEAM_SETS } from './team.screen.js';

/** The records behind the numbers of every screen (`POST /records`), each set where its number is counted. */
const SETS: Readonly<Record<RecordSetKey, RecordSet>> = { ...SALES_SETS, ...SUPPORT_SETS, ...TEAM_SETS, ...RENEWALS_SETS, 'overdue-work': OVERDUE_SET };

/** "All time" starts before any record; the bars of a chart aren't needed here. */
const EVER = '2000-01-01';

/** The pressed days in either order; one of them alone is that day. */
function pressedDays(from: string | null | undefined, to: string | null | undefined): DaysDto | null {
    const [first, last] = [from ?? to, to ?? from];
    if (!first || !last) return null;
    return first <= last ? { from: first, to: last } : { from: last, to: first };
}

/**
 * One page of the records a number counts, under the same people and period, narrowed to what was pressed. 403 for a
 * role that lists none of the set's modules, or a person the viewer may not pick.
 */
export async function loadRecords(body: unknown, user: AuthUser, now = new Date()): Promise<RecordsDto> {
    const input = recordsSchema.parse(body ?? {});
    const set = SETS[input.set];
    assertLists(user, ...set.modules);
    const asked = askedBy(user, input.people, now);
    const period = await askedPeriod(input.period, asked.clock, input.period.preset === 'all' ? EVER : null);
    const { page, limit, where } = input;
    const { count, amount, rows } = await set.list({ ...asked, period, days: pressedDays(input.from, input.to), where, page, limit });
    return { asOf: now.toISOString(), count, amount, money: set.money, page, limit, rows };
}
