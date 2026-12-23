'use client';

import { useState } from 'react';
import Link from 'next/link';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import { Box, Button } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { SupportScreenDto } from '@/types/dashboardScreens.types';
import type { Sx } from '../../kit/dash';
import { GAP, TileRow } from '../../kit/Layout';
import { EmptyNote, GhostCard } from '../../kit/States';
import { ScreenGate, type ScreenProps } from '../ScreenGate';
import { TicketLoadPanel } from './TicketLoadPanel';
import type { TicketPart } from './ticketQueue';
import { TicketQueuePanel } from './TicketQueuePanel';
import { TicketTiles } from './TicketTiles';
import { TicketTopicsPanel } from './TicketTopicsPanel';
import { TicketTrendPanel } from './TicketTrendPanel';

/**
 * Support: are customers waiting too long?
 *
 * Layout: list and detail. Tiles that narrow the one list of open tickets, beside who has them; below it whether more
 * comes in than goes out, beside what it is about.
 */
export function SupportScreen({ filters }: ScreenProps) {
    return (
        <ScreenGate screen="support" input={filters} ghost={<SupportGhost />} empty={<NoTickets />}>
            {(data, stale) => <Support data={data} stale={stale} />}
        </ScreenGate>
    );
}

/** With this few people the side is no taller than the list of tickets: the chart takes the row below them both. */
const FEW = 3;

/**
 * Where the cards stand by how many people there are to compare. On a wide screen the tickets and the chart have who has
 * them and what they are about at their side, on a tablet those two share the last row, on a phone all follow each other.
 */
const placesOf = (people: number): Sx => ({
    display: 'grid',
    gap: GAP,
    alignItems: 'start',
    gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: `repeat(${people > 1 ? 2 : 1}, minmax(0, 1fr))`, lg: 'minmax(0, 8fr) minmax(0, 4fr)' },
    gridTemplateAreas: {
        xs: '"queue" "trend"',
        md: people > 1 ? '"queue queue" "trend trend"' : '"queue" "trend"',
        lg: people > FEW ? '"queue side" "trend side"' : people > 1 ? '"queue side" "trend trend"' : '"queue queue" "trend side"',
    },
    // A side taller than the two cards beside it opens no gap between them.
    gridTemplateRows: { lg: 'auto 1fr' },
});
const SIDE: Sx = { gridArea: 'side', display: { xs: 'contents', lg: 'grid' }, gap: GAP, gridTemplateColumns: 'minmax(0, 1fr)' };

/** Rows of the list that stand as tall as the two cards beside it (48 px a person, 44 px a topic; 56 px a row). */
const rowsBeside = (people: number, topics: number) => Math.min(10, Math.max(8, Math.round((86 + 48 * people + 44 * topics) / 56)));

function Support({ data, stale }: { data: SupportScreenDto; stale: boolean }) {
    const [picked, setPicked] = useState<TicketPart | null>(null);
    // Nobody's tickets aren't counted once people are picked.
    const part = data.narrowed && picked === 'unassigned' ? null : picked;
    const people = data.load.length;
    return (
        <>
            <TicketTiles data={data} stale={stale} part={part} onPart={setPicked} />
            <Box sx={placesOf(people)}>
                <TicketQueuePanel data={data} stale={stale} part={part} onClear={() => setPicked(null)} limit={people > 1 && people <= FEW ? rowsBeside(people, data.natures.length) : undefined} sx={{ gridArea: 'queue' }} />
                <TicketTrendPanel data={data} stale={stale} sx={{ gridArea: 'trend' }} />
                <Box sx={SIDE}>
                    {/* With one person's tickets only, there is no load to compare. */}
                    {people > 1 && <TicketLoadPanel data={data} stale={stale} />}
                    <TicketTopicsPanel data={data} stale={stale} limit={people > 1 ? 10 : undefined} />
                </Box>
            </Box>
        </>
    );
}

const SupportGhost = () => (
    <>
        <TileRow count={6} label="Loading">
            {[0, 1, 2, 3, 4, 5].map((i) => (
                <GhostCard key={i} height={114} />
            ))}
        </TileRow>
        <Box sx={placesOf(FEW + 1)}>
            <GhostCard height={572} rows={9} sx={{ gridArea: 'queue' }} />
            <GhostCard height={{ xs: 420, md: 482 }} sx={{ gridArea: 'trend' }} />
            <Box sx={SIDE}>
                <GhostCard height={364} rows={5} />
                <GhostCard height={514} rows={8} />
            </Box>
        </Box>
    </>
);

function NoTickets() {
    const { can } = usePermissions();
    return (
        <EmptyNote Icon={SupportAgentOutlinedIcon} title="The tickets that wait, who has them, and how fast they are answered">
            {can('tickets', 'create') && (
                <Button component={Link} href={ROUTES.TICKET_NEW} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    New ticket
                </Button>
            )}
        </EmptyNote>
    );
}
