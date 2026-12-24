import type { MedianDto, RecordField, RecordRowDto, RecordSetKey, SupportScreenDto } from '@/types/dashboardScreens.types';

/** What the ticket dashlets share: the figures over the list, the parts of the open tickets, and what tickets are about. */

/** From this many tickets on, a share or a change in percent says something. */
export const ENOUGH = 5;
/** Customers wait too long: under half of the tickets with a target for it made it. */
export const isPoor = ({ aimed, inTime }: Pick<MedianDto, 'aimed' | 'inTime'>): boolean => aimed >= ENOUGH && inTime * 2 < aimed;

/** The figures, in the order they stand. */
export const TICKET_TILES = ['late', 'soon', 'unassigned', 'open', 'response', 'resolution'] as const;
export type TicketTile = (typeof TICKET_TILES)[number];
/** The ones of `tiles` there are: without an SLA policy nothing measures how long customers wait. */
export const openTicketTiles = ({ timed }: Pick<SupportScreenDto, 'timed'>, tiles: readonly TicketTile[]): TicketTile[] => tiles.filter((tile) => timed || (tile !== 'response' && tile !== 'resolution'));

/** What a figure narrows the list to. */
export type TicketPart = 'late' | 'soon' | 'unassigned';

interface PartFace {
    /** On the chip that takes it off again. */
    label: string;
    /** All of it, as a heading. */
    title: string;
    set: RecordSetKey;
    holds: (row: RecordRowDto) => boolean;
    /** While there is none. */
    none: string;
}

/** The parts by the names the answer counts them under (`data[part]`). */
export const TICKET_PARTS: Readonly<Record<TicketPart, PartFace>> = {
    late: { label: 'Late', title: 'Late tickets', set: 'late-tickets', holds: (row) => row.state === 'late', none: 'Nothing is late' },
    soon: { label: 'Due soon', title: 'Tickets due soon', set: 'soon-tickets', holds: (row) => row.tone === 'warn', none: 'Nothing is due within 24 hours' },
    unassigned: { label: 'Unassigned', title: 'Unassigned tickets', set: 'unassigned-tickets', holds: (row) => row.owner === null, none: 'Every open ticket has someone' },
};

/** How urgent an open ticket is, in the order to work through them. A stopped clock waits with the later ones. */
const URGENCY = ['Late', 'Due soon', 'Later'] as const;
export const urgencyOf = (row: Pick<RecordRowDto, 'state' | 'tone'>): (typeof URGENCY)[number] => (row.state === 'late' ? 'Late' : row.tone === 'warn' ? 'Due soon' : 'Later');

/**
 * The tickets the list starts with. The answer holds the first ten of all of them and of each part, by the time they have
 * left; a slow ticket's SLA can warn while others with less time left are fine, so the due soon ones are put together here.
 */
export const queueRows = (queue: readonly RecordRowDto[], part: TicketPart | null): RecordRowDto[] =>
    part ? queue.filter(TICKET_PARTS[part].holds) : URGENCY.flatMap((urgency) => queue.filter((row) => urgencyOf(row) === urgency));
/** The rows of a list of `limit` that can be shown: past the ones the answer holds by itself, or was asked for, it has gaps. */
export const shownRows = (count: number, limit: number): number => {
    const wanted = count === limit + 1 ? count : limit;
    return limit > ANSWERED ? wanted : Math.min(ANSWERED, wanted);
};
const ANSWERED = 10;

/** What the tickets that were opened can be told apart by. */
export const TICKET_TOPICS = {
    natures: { label: 'Nature', field: 'nature', unset: 'No nature' },
    organizations: { label: 'Organization', field: 'organization', unset: 'No organization' },
    priorities: { label: 'Priority', field: 'priority', unset: 'No priority' },
} as const satisfies Record<string, { label: string; field: RecordField; unset: string }>;
export type TicketTopic = keyof typeof TICKET_TOPICS;
export const TICKET_TOPIC_KEYS = Object.keys(TICKET_TOPICS) as TicketTopic[];
