import type { AuthUser } from '../../types/user.types.js';
import { waitingApprovals } from './screens/screen.approvals.js';
import { askedBy, cachedScreen, mostRows, nowScreenSchema, type Asked } from './screens/screen.context.js';
import { firstOf } from './screens/screen.records.js';
import { ATTENTION_KINDS, type AttentionDto, type AttentionKind, type RecordListDto, type RecordSetKey } from './screens/screen.types.js';

/**
 * The Needs attention widget (Jira CRM-672): what is slipping, in one place, for the page's people. Every kind is a set
 * the fixed screens count too, so the widget and a screen can't disagree, and its rows are rows of that set, with the
 * same actions:
 *
 * - **tickets**: late, or due soon (Support);
 * - **overdue**: activities and follow-ups due before today (Today, Team);
 * - **approvals**: what waits for the viewer's own decision, whoever the page shows;
 * - **deals**: open deals that went quiet (Sales).
 *
 * A kind the viewer's role doesn't list is left out.
 */

/** Rows a kind lists until the widget asks for more; its count still counts them all. */
const ATTENTION_ROWS = 8;

const SET_OF: Readonly<Record<AttentionKind, RecordSetKey | null>> = { tickets: 'pressing-tickets', overdue: 'overdue-work', approvals: null, deals: 'quiet-deals' };

async function approvals(asked: Asked, most: number): Promise<RecordListDto | null> {
    const waiting = await waitingApprovals(asked);
    return waiting && { count: waiting.count, amount: 0, rows: waiting.rows.slice(0, most) };
}

const attentionSchema = nowScreenSchema.pick({ people: true, rows: true, fresh: true });

/** What needs attention among the page's people, as the viewer may see it. 403 for a person they may not pick. */
export async function loadAttention(body: unknown, user: AuthUser, now = new Date()): Promise<AttentionDto> {
    const { people, rows, fresh } = attentionSchema.parse(body ?? {});
    const most = mostRows(ATTENTION_ROWS, rows);
    const asked = await askedBy(user, people, now, { fresh });
    return cachedScreen('attention', asked, most, async () => {
        const groups = await Promise.all(
            ATTENTION_KINDS.map(async (kind) => {
                const set = SET_OF[kind];
                const list = await (set ? firstOf(set, asked, most) : approvals(asked, most));
                return list ? [{ kind, set, ...list }] : [];
            }),
        );
        return { asOf: now.toISOString(), day: asked.clock.day, groups: groups.flat() };
    });
}
