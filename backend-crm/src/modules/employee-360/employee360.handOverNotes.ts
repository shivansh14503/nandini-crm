import { prisma } from '../../config/prisma.js';
import type { HandOver } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { reminderBody } from '../customer-360/customer360.remind.js';
import { formatDay } from '../notifications/notification.format.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { MY_360_ENTITY_MODULE } from './employee360.links.js';
import { wordsFor } from './employee360.names.js';
import { lower } from './employee360.people.js';
import type { HandedModule } from './employee360.types.js';
import type { OpenItem } from './employee360.work.js';

/**
 * Who is told when work changes hands while somebody is away (CRM-747): the deputy what they have now and until when, the owner
 * when somebody else handed it over and when it is back, and the deputy when it goes back before the day they were told. One
 * notification to each, however many things it is about.
 */

const KIND = 'work_handed_over';
/** Things a notification names. */
const NAMED = 3;

const things = (count: number): string => (count === 1 ? '1 thing' : `${count} things`);
/** `Palak Jain, Shashi Ranjan and Neha Kapoor`. */
const listed = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** What a deputy is told. `lines`: what each thing is. Pure. */
export function takenOverText(owner: string, back: string, lines: readonly string[]): Pick<NotificationInput, 'title' | 'body'> {
    const more = lines.length - NAMED;
    return { title: `You have ${things(lines.length)} of ${owner} until ${back}`, body: [...lines.slice(0, NAMED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ') };
}

/** What the owner is told when somebody else handed their work over. Pure. */
export const handedOverText = (by: string, back: string, deputies: readonly { name: string; count: number }[]): Pick<NotificationInput, 'title' | 'body'> => {
    const count = deputies.reduce((sum, one) => sum + one.count, 0);
    return { title: `${things(count)} of yours ${count === 1 ? 'is' : 'are'} with others until ${back}`, body: `${by} handed ${count === 1 ? 'it' : 'them'} over to ${listed(deputies.map(({ name }) => name))}.` };
};

/** What the owner is told when it is back. Pure. */
export const backText = (count: number, deputies: readonly string[]): Pick<NotificationInput, 'title' | 'body'> => ({ title: `${things(count)} ${count === 1 ? 'is' : 'are'} back with you`, body: `From ${listed(deputies)}, who looked after ${count === 1 ? 'it' : 'them'} while you were away.` });

const base = { kind: KIND, entityModule: MY_360_ENTITY_MODULE, entityId: null } as const;

/** Things that go with another (the deal of a renewal) aren't counted besides it. */
const counted = (rows: readonly HandOver[]): HandOver[] => rows.filter(({ partOf }) => partOf === null);

export async function tellOfHandOver(handed: readonly { row: HandOver; item: OpenItem & { module: HandedModule } }[], owner: { username: string; name: string }, people: readonly (AuthUser & { name: string })[], back: string, viewer: AuthUser): Promise<void> {
    if (handed.length === 0) return;
    const formats = await companyFormatsService.load();
    const dayText = (day: string) => formatDay(day, formats);
    const nameOf = new Map(people.map((one) => [lower(one.username), one]));
    const byDeputy = [...Map.groupBy(handed, ({ row }) => lower(row.deputy))].flatMap(([username, its]) => (nameOf.has(username) ? [{ deputy: nameOf.get(username)!, its }] : []));
    const notes = await Promise.all(
        byDeputy
            .filter(({ deputy }) => lower(deputy.username) !== lower(viewer.username))
            .map(async ({ deputy, its }): Promise<NotificationInput> => {
                // Named as the deputy sees them: they are who reads it.
                const wordsOf = await wordsFor(its.map(({ item }) => item), deputy);
                const lines = its.map(({ item }) => {
                    const words = wordsOf(item);
                    return reminderBody({ kind: item.kind, title: words?.title ?? null, day: item.day }, words?.organization?.name ?? null, dayText);
                });
                return { ...base, ...takenOverText(owner.name, dayText(back), lines), username: deputy.username, actor: viewer.username, dedupeKey: `hand-over:${its[0].row.id}:${deputy.username}` };
            }),
    );
    if (lower(owner.username) !== lower(viewer.username)) {
        const by = nameOf.get(lower(viewer.username))?.name ?? viewer.username;
        notes.push({ ...base, ...handedOverText(by, dayText(back), byDeputy.map(({ deputy, its }) => ({ name: deputy.name, count: its.length }))), username: owner.username, actor: viewer.username, dedupeKey: `hand-over:${handed[0].row.id}:${owner.username}` });
    }
    await notify(notes);
}

/** `early`: before the day the deputies were told. `by`: who took it back; null when it went back by itself. */
export async function tellOfReturn(returned: readonly HandOver[], { early, by }: { early: boolean; by: string | null }): Promise<void> {
    const rows = counted(returned);
    if (rows.length === 0) return;
    const people = await prisma.user.findMany({ where: { username: { in: [...new Set(rows.flatMap(({ owner, deputy }) => [owner, deputy]))] } }, select: { username: true, fullName: true } });
    const names = new Map(people.map(({ username, fullName }) => [lower(username), fullName.trim() || username]));
    const nameOf = (username: string) => names.get(lower(username)) ?? username;
    const notes: NotificationInput[] = [];
    for (const its of Map.groupBy(rows, ({ owner }) => lower(owner)).values()) {
        const [{ id, owner }] = its;
        const byDeputy = [...Map.groupBy(its, ({ deputy }) => lower(deputy)).values()];
        if (by === null || lower(by) !== lower(owner)) notes.push({ ...base, ...backText(its.length, byDeputy.map(([{ deputy }]) => nameOf(deputy))), username: owner, actor: by ?? 'system', dedupeKey: `hand-over-back:${id}:${owner}` });
        if (early) {
            for (const theirs of byDeputy) {
                const [{ deputy }] = theirs;
                if (by !== null && lower(by) === lower(deputy)) continue;
                notes.push({ ...base, title: `${things(theirs.length)} went back to ${nameOf(owner)}`, body: null, username: deputy, actor: by ?? 'system', dedupeKey: `hand-over-back:${id}:${deputy}` });
            }
        }
    }
    await notify(notes);
}
