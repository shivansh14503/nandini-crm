'use client';

import { Box } from '@mui/material';
import type { SupportScreenDto, TicketLoadDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, LegendItem, MoreButton, Swatch } from '../../kit/Card';
import { dash, ellipsis, focusRing, hatch, HOVER, MORPH, stillSx, tint, type } from '../../kit/dash';
import { useShowAll } from '../../kit/useShowAll';
import { useDesk } from '../../records/desk';
import { OwnerMark } from '../../records/RecordRows';

export interface TicketLoadPanelProps {
    data: Pick<SupportScreenDto, 'load'>;
    stale: boolean;
    title: string;
    /** Rows before "Show all". */
    limit: number;
}

const nameOf = ({ person }: TicketLoadDto) => person?.name ?? 'Unassigned';

/** The parts of a bar, the worst first, so the late ones start at one line and compare. */
const PARTS = [
    { key: 'late', label: 'Late', fill: hatch(dash.bad), count: (row: TicketLoadDto) => row.late },
    { key: 'soon', label: 'Due soon', fill: dash.warn, count: (row: TicketLoadDto) => row.soon },
    { key: 'later', label: 'Later', fill: tint(dash.accent, 45), count: (row: TicketLoadDto) => row.open - row.late - row.soon },
] as const;

/** Who has the open tickets, and whose are late: a bar for each person, all on one scale. A row lists that person's. */
export function TicketLoadPanel({ data: { load }, stale, title, limit }: TicketLoadPanelProps) {
    const desk = useDesk();
    const [all, showAll] = useShowAll(limit);
    const max = Math.max(...load.map((row) => row.open));
    const people = load.filter((row) => row.person);
    const nobodys = load.filter((row) => !row.person);
    // One hidden row is worth its place more than a button that says so. What nobody has always shows.
    const shown = all || load.length <= limit + 1 ? load : [...people.slice(0, Math.max(1, limit - nobodys.length)), ...nobodys];
    return (
        <Card
            title={title}
            aside={PARTS.map(({ key, label, fill }) => (
                <LegendItem key={key} mark={<Swatch sx={{ background: fill }} />}>
                    {label}
                </LegendItem>
            ))}
            stale={stale}
        >
            <Box component="ul" sx={{ m: 0, mx: '-10px', p: 0, listStyle: 'none' }}>
                {shown.map((row) => (
                    <LoadRow
                        key={row.person?.username ?? ''}
                        row={row}
                        max={max}
                        onPick={() => desk.show({ title: 'Open tickets', set: 'open-tickets', where: [{ field: 'owner', value: row.person?.username ?? '', label: nameOf(row) }] })}
                    />
                ))}
            </Box>
            {load.length > shown.length && <MoreButton onClick={showAll} sx={{ ml: '-10px' }}>Show all {fmtCount(load.length)}</MoreButton>}
        </Card>
    );
}

function LoadRow({ row, max, onPick }: { row: TicketLoadDto; max: number; onPick: () => void }) {
    const { person, open, late, soon } = row;
    const name = nameOf(row);
    const parts = [late > 0 && `${fmtCount(late)} late`, soon > 0 && `${fmtCount(soon)} due soon`].filter(Boolean);
    return (
        <li>
            <Box
                component="button"
                type="button"
                onClick={onPick}
                aria-label={[`${name}: ${fmtCount(open)} open`, ...parts, person?.away && 'on leave'].filter(Boolean).join(', ')}
                data-tip={[`${fmtCount(open)} open`, name, parts.join(' · '), person?.away && 'On leave'].filter(Boolean).join('\n')}
                sx={{
                    appearance: 'none',
                    width: '100%',
                    minHeight: 48,
                    px: '10px',
                    py: '6px',
                    border: 0,
                    borderRadius: '10px',
                    background: 'none',
                    font: 'inherit',
                    color: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'grid',
                    gridTemplateColumns: '28px minmax(0, 1fr) minmax(24px, auto)',
                    gridTemplateAreas: '"mark name open" "mark bar open"',
                    alignItems: 'center',
                    columnGap: '12px',
                    rowGap: '5px',
                    transition: `background-color ${HOVER}`,
                    '&:hover': { backgroundColor: tint(dash.accent, 6) },
                    ...focusRing,
                }}
            >
                {/* The row says who it is; the avatar's own tooltip would only repeat it. */}
                <Box component="span" sx={{ gridArea: 'mark', display: 'grid', pointerEvents: 'none' }}>
                    <OwnerMark person={person} />
                </Box>
                <Box component="span" sx={{ gridArea: 'name', display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0, ...type.body, lineHeight: 1.3 }}>
                    <Box component="span" sx={{ ...ellipsis, ...(person ? {} : { color: dash.ink2 }) }}>
                        {name}
                    </Box>
                    {person?.away && <Box component="span" sx={{ ...type.small, flexShrink: 0 }}>On leave</Box>}
                    {late > 0 && <Box component="span" sx={{ ...type.small, flexShrink: 0, ml: 'auto', fontWeight: 600, color: dash.badText }}>{fmtCount(late)} late</Box>}
                </Box>
                <Box component="span" aria-hidden data-ink data-tip-at sx={{ gridArea: 'bar', height: 6, display: 'flex', gap: '2px', '& > span': { borderRadius: '3px', transition: `width ${MORPH}`, ...stillSx } }}>
                    {PARTS.map(({ key, fill, count }) => count(row) > 0 && <Box key={key} component="span" style={{ width: `max(${((100 * count(row)) / max).toFixed(2)}%, 4px)`, background: fill }} />)}
                </Box>
                <Box component="span" sx={{ gridArea: 'open', textAlign: 'right', ...type.body, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {fmtCount(open)}
                </Box>
            </Box>
        </li>
    );
}
