'use client';

import TaskAltIcon from '@mui/icons-material/TaskAlt';
import type { SupportScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton } from '../../kit/Card';
import type { Sx } from '../../kit/dash';
import { FilterChip } from '../../kit/FilterChip';
import { EmptyNote } from '../../kit/States';
import { useDesk } from '../../records/desk';
import { RecordRows } from '../../records/RecordRows';
import { queueRows, TICKET_PARTS, urgencyOf, type TicketPart } from './ticketQueue';

export interface TicketQueuePanelProps {
    data: SupportScreenDto;
    stale: boolean;
    /** Only these of the open tickets; null = all of them. */
    part?: TicketPart | null;
    /** Takes the narrowing off again; left out where the part is all the card is for. */
    onClear?: () => void;
    /** Rows listed, at most 10; the records panel has the rest. */
    limit?: number;
    sx?: Sx;
}

const ALL = { title: 'Open tickets', set: 'open-tickets', none: 'No ticket is open' } as const;

/** The open tickets in the order to work through them: late first, then the least time left. Each can be taken, assigned, planned or called about from here. */
export function TicketQueuePanel({ data, stale, part = null, onClear, limit = 8, sx }: TicketQueuePanelProps) {
    const desk = useDesk();
    const { title, set, none } = part ? TICKET_PARTS[part] : ALL;
    const count = part ? data[part] : data.open;
    const heading = part && !onClear ? title : ALL.title;
    // One hidden row is worth its place more than a button that says so.
    const rows = queueRows(data.queue, part).slice(0, count === limit + 1 ? count : limit);
    return (
        <Card title={heading} figure={count > 0 && fmtCount(count)} aside={part && onClear && <FilterChip label={TICKET_PARTS[part].label} onClear={onClear} />} stale={stale} flush sx={sx}>
            {count === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={none} />
            ) : (
                <>
                    <RecordRows key={part ?? 'all'} label={title} rows={rows} lead="owner" asOf={data.asOf} today={data.day} groupOf={part ? undefined : urgencyOf} />
                    {count > rows.length && (
                        <MoreButton onClick={() => desk.show({ title, set })} sx={{ mx: { xs: '6px', md: '10px' } }}>
                            Show all {fmtCount(count)}
                        </MoreButton>
                    )}
                </>
            )}
        </Card>
    );
}
