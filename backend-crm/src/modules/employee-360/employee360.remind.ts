import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { reminderBody } from '../customer-360/customer360.remind.js';
import { clockAt, loadConfigs } from '../dashboards/screens/screen.context.js';
import { formatDay } from '../notifications/notification.format.js';
import { remindersOf, sendReminder, type RemindDto } from '../pulse/pulse.remind.js';
import { wordsFor } from './employee360.names.js';
import { everyEmployee, lower, openEmployee } from './employee360.people.js';
import { everyItem } from './employee360.work.js';

/**
 * The Remind button of somebody's page: a notification to them about one of their late things. At most one in two hours for each
 * thing, whoever asks (as in Pulse, whose reminder it is).
 */

const remindSchema = z.object({
    module: z.enum(['leads', 'opportunities', 'quotations', 'contracts', 'tickets', 'activities', 'development-projects']),
    id: z.string().trim().min(1).max(50),
});

/** POST /api/employee-360/people/:username/remind. */
export async function remindEmployee(username: string, body: unknown, viewer: AuthUser, now = new Date()): Promise<RemindDto> {
    const { module, id } = remindSchema.parse(body ?? {});
    const clock = clockAt(now);
    const [everybody, configs] = await Promise.all([everyEmployee(clock), loadConfigs()]);
    const employee = openEmployee(everybody, username, viewer);
    if (employee.id === viewer.id) throw HttpError.badRequest('You can’t remind yourself.');
    const item = (await everyItem(clock, configs)).find((one) => one.module === module && one.id === id && one.late && one.owners.includes(lower(username)));
    if (!item) throw HttpError.badRequest('This is done or moved by now. Refresh the page.');
    const before = (await remindersOf([item], now)).get(`${module}:${id}`);
    if (before) return { remindedAt: before.toISOString() };

    // Named as they see it: they are who reads it.
    const [wordsOf, formats] = await Promise.all([wordsFor([item], { id: employee.id, username: employee.username, role: employee.role }), companyFormatsService.load()]);
    const words = wordsOf(item);
    const text = reminderBody({ kind: item.kind, title: words?.title ?? null, day: item.day }, words?.organization?.name ?? null, (day) => formatDay(day, formats));
    return sendReminder({ username: employee.username, body: text, entityModule: module, entityId: id }, viewer, now);
}
