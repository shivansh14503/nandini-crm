import type { QueueRowDto, TodayScreenDto } from '@/types/dashboardScreens.types';

/** The parts of the day's queue: what a tile of the Today screen, or a widget of a saved dashboard, narrows it to. */
export type QueuePart = 'late' | 'overdue' | 'today' | 'tickets' | 'approvals' | 'renewals';

interface PartFace {
    label: string;
    /** Rows of the part, listed or not. */
    count: (data: TodayScreenDto) => number;
    holds: (row: QueueRowDto) => boolean;
    /** While there is none. */
    none: string;
}

export const QUEUE_PARTS: Readonly<Record<QueuePart, PartFace>> = {
    late: { label: 'Late', count: (data) => data.late, holds: (row) => row.group === 'late', none: 'Nothing is late' },
    // Without the tickets: work that was planned.
    overdue: { label: 'Overdue', count: (data) => data.late - (data.tickets?.late ?? 0), holds: (row) => row.group === 'late' && row.module !== 'tickets', none: 'Nothing is overdue' },
    today: { label: 'Today', count: (data) => data.today.total, holds: (row) => row.group === 'today', none: 'Nothing is planned for today' },
    tickets: { label: 'Tickets', count: (data) => data.tickets?.open ?? 0, holds: (row) => row.module === 'tickets', none: 'No ticket is open for you' },
    approvals: { label: 'Approvals', count: (data) => data.approvals ?? 0, holds: (row) => row.module === 'approvals', none: 'Nothing waits for your approval' },
    renewals: { label: 'Renewals', count: (data) => data.renewals ?? 0, holds: (row) => row.module === 'contracts', none: 'None of your contracts ends in the next 30 days' },
};
