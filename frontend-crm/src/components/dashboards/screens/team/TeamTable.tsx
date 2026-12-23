'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { FLOAT_INSET, NAVBAR_HEIGHT } from '@/theme/glass';
import type { TeamRowDto, TeamScreenDto } from '@/types/dashboardScreens.types';
import { Bullet } from '../../kit/Bullet';
import { CARD_PAD } from '../../kit/Card';
import { dash, ellipsis, HOVER, plainButton, stillSx, tint, tnum, type, type Sx } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { DayCells, DayHeads } from './DayCells';
import { BULLET_SHARE, COLUMN_FACES, daysOf, factOf, type TeamColumn, type TeamFact, type TeamSort } from './teamFigures';
import { FactMark, NotOpen, ProblemChips, tonedSx, type ProblemChipsProps } from './TeamMarks';

export interface TeamRowsProps {
    /** What the list is, for screen readers. */
    title: string;
    rows: readonly TeamRowDto[];
    columns: readonly TeamColumn[];
    data: TeamScreenDto;
    /** The end of every bullet's track: one scale for all of them. */
    top: number;
    /** From how wide a card on the columns stand in a table, stand at ease, and problems are written out (`roomFor`). */
    room: { table: number; ease: number; words: number };
}

export interface TeamTableProps extends TeamRowsProps {
    sort: TeamSort;
    onSort: (by: TeamSort['by']) => void;
    /** The headings stay in sight under the app's bar while the page scrolls. */
    docked: boolean;
}

/** The amounts stand in a column of their own, before their bullets; late tickets after the open ones. */
const AMOUNT = 58;
const LATE = 52;
const BULLET_GAP = 12;
/** The bullet where it stands under its amount. */
const SMALL_BULLET = 84;
/** A number's button takes the space around it, and its digits stay in line with the heading. */
const hitSx: Sx = { px: 'var(--hit)', mx: 'calc(-1 * var(--hit))', minHeight: 28, fontSize: '0.875rem', fontWeight: 500, '@media (pointer: coarse)': { minHeight: 40 } };

/** Just under the edge of the app's bar, so that no row shows between them. */
const dockSx: Sx = { position: 'sticky', top: FLOAT_INSET + NAVBAR_HEIGHT - 1, zIndex: 1, backgroundColor: dash.card, boxShadow: `0 1px 0 ${dash.line}`, '&:focus-within': { zIndex: 2 } };

/** Its label stands over the amounts, and it keeps the place of the bullets where nobody below has one. */
const wonHeadSx: Sx = {
    textAlign: 'left',
    '& > button': { minWidth: `calc(${AMOUNT}px + 2 * var(--pad))`, textAlign: 'right' },
    '&::after': { content: '""', display: 'inline-block', width: `calc(var(--bullet) + ${BULLET_GAP}px)` },
};

const cellSx: Sx = { p: 0, px: 'var(--pad)', height: 52, borderTop: `1px solid ${dash.line}`, textAlign: 'right', whiteSpace: 'nowrap', ...type.body };

/**
 * The team side by side: a row a person, a column a figure, each number opening its records. A press on a heading sorts by
 * it. It lays itself out by the width of its card, and makes way for `TeamBlocks` where that is too narrow for it.
 */
export function TeamTable({ title, rows, columns, data, top, room, sort, onSort, docked }: TeamTableProps) {
    /** Too narrow to stand at ease: the bullet goes under its amount. */
    const tight = `@container (max-width: ${room.ease - 1}px)`;
    const last = columns.length - 1;
    const late = data.people.some(({ tickets }) => tickets?.late);
    const headOf = (by: TeamSort['by'], label: string, tip: string | undefined, sx?: Sx, face?: ReactNode) => (
        <Head key={by} label={label} tip={tip} sorted={sort.by === by ? (sort.up ? 'ascending' : 'descending') : undefined} onSort={() => onSort(by)} sx={sx}>
            {face}
        </Head>
    );
    return (
        <Box
            component="table"
            aria-label={title}
            sx={{
                width: '100%',
                borderCollapse: 'separate',
                borderSpacing: 0,
                ...tnum,
                '--pad': '12px',
                '--hit': '11px',
                '--day': '28px',
                '--bullet': `clamp(110px, calc(110px + (100cqw - ${room.ease}px) * ${BULLET_SHARE}), 44cqw)`,
                [tight]: { '--pad': '6px', '--hit': '8px' },
                '@media (pointer: coarse)': { '--day': '32px', '--hit': '12px' },
                [`@container (max-width: ${room.words - 1}px)`]: { '& .word': { display: 'none' } },
                [`@container (max-width: ${room.table - 1}px)`]: { display: 'none' },
                ...(docked ? { '& thead th': dockSx } : {}),
                '& tbody tr > *': { transition: `background-color ${HOVER}`, ...stillSx },
                '& tbody tr:hover > *': { backgroundColor: tint(dash.accent, 4) },
            }}
        >
            <thead>
                <tr>
                    {headOf('name', 'Person', undefined, { textAlign: 'left', pl: CARD_PAD, '& svg': { right: 'auto', left: 'calc(100% + 4px)' } })}
                    {columns.map((column, i) =>
                        headOf(
                            column,
                            COLUMN_FACES[column].label,
                            COLUMN_FACES[column].tip,
                            {
                                ...(column === 'won' ? wonHeadSx : {}),
                                ...(column === 'tickets' && late ? { '& > button': { mr: `calc(${LATE}px - var(--pad))` } } : {}),
                                ...(i === last ? { pr: CARD_PAD } : {}),
                                // Two words over a narrow column stand on two lines.
                                [tight]: { whiteSpace: 'normal', ...(column === 'won' ? { '& > button': { minWidth: `calc(${SMALL_BULLET}px + 2 * var(--pad))`, textAlign: 'right' }, '&::after': { content: 'none' } } : {}) },
                            },
                            column === 'days' ? <DayHeads workdays={data.workdays} today={data.day} /> : undefined,
                        ),
                    )}
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr key={row.person.username}>
                        <Box component="th" scope="row" sx={{ ...cellSx, width: '100%', maxWidth: 0, pl: CARD_PAD, textAlign: 'left', fontWeight: 500 }}>
                            <Person row={row} columns={columns} data={data} />
                        </Box>
                        {columns.map((column, i) => (
                            <Box key={column} component="td" sx={{ ...cellSx, ...(column === 'won' ? { textAlign: 'left', [tight]: { textAlign: 'right' } } : {}), ...(i === last ? { pr: CARD_PAD } : {}) }}>
                                <Cell column={column} row={row} data={data} top={top} late={late} tight={tight} />
                            </Box>
                        ))}
                    </tr>
                ))}
            </tbody>
        </Box>
    );
}

interface HeadProps {
    label: string;
    tip?: string;
    sorted?: 'ascending' | 'descending';
    onSort: () => void;
    /** Drawn in place of the label. */
    children?: ReactNode;
    sx?: Sx;
}

/** A heading that sorts by its column. The mark of the sorted one stands in the space beside it, so nothing moves. */
function Head({ label, tip, sorted, onSort, children, sx }: HeadProps) {
    return (
        <Box component="th" scope="col" aria-sort={sorted} sx={{ p: 0, px: 'var(--pad)', height: 32, textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 'inherit', ...type.small, lineHeight: 1.15, ...sx }}>
            <Box
                component="button"
                type="button"
                onClick={onSort}
                aria-label={children ? label : undefined}
                data-tip={tip}
                sx={{
                    ...plainButton,
                    position: 'relative',
                    minHeight: 32,
                    px: 'var(--pad)',
                    mx: 'calc(-1 * var(--pad))',
                    borderRadius: '8px',
                    textAlign: 'inherit',
                    fontWeight: sorted ? 600 : 500,
                    color: sorted ? dash.ink : dash.muted,
                    transition: `color ${HOVER}`,
                    '&:hover': { color: 'var(--crm-text-blue-700)' },
                }}
            >
                <Box component="span" sx={{ position: 'relative', display: 'inline-block' }}>
                    {sorted && (
                        <Box component="svg" viewBox="0 0 8 7" aria-hidden sx={{ position: 'absolute', top: 'calc(50% - 3px)', right: 'calc(100% + 4px)', width: 7, height: 6, transform: sorted === 'descending' ? 'rotate(180deg)' : 'none' }}>
                            <path d="M4 0.6 7.6 6.4H0.4z" fill="currentColor" />
                        </Box>
                    )}
                    {children ?? label}
                </Box>
            </Box>
        </Box>
    );
}

const Person = ({ row, columns, data }: ProblemChipsProps) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <Box component="span" aria-hidden sx={{ display: 'inline-flex' }}>
            <UserAvatar name={row.person.name} photoUrl={row.person.photoUrl} size={28} />
        </Box>
        <Box component="span" data-tip={row.person.name} sx={ellipsis}>
            {row.person.name}
        </Box>
        <Box component="span" sx={{ display: 'inline-flex', gap: '4px', flexShrink: 0 }}>
            <ProblemChips row={row} columns={columns} data={data} />
        </Box>
    </Box>
);

interface CellProps extends Pick<TeamRowsProps, 'data' | 'top'> {
    column: TeamColumn;
    row: TeamRowDto;
    /** Somebody has late tickets: the open ones leave room for them. */
    late: boolean;
    tight: string;
}

function Cell({ column, row, data, top, late, tight }: CellProps) {
    if (column === 'days') {
        const days = daysOf(row, data);
        return days ? <DayCells name={row.person.name} days={days} /> : <NotOpen sx={{ width: '100%' }} />;
    }
    const fact = factOf(row, column, data);
    if (!fact) return <NotOpen sx={column === 'won' ? { ml: `${AMOUNT - 28}px` } : column === 'tickets' && late ? { mr: `${LATE}px` } : undefined} />;
    if (column === 'won') return <WonMark fact={fact} row={row} top={top} tight={tight} />;
    if (column !== 'tickets' || !late) return <Count fact={fact} />;
    const overdue = factOf(row, 'late', data);
    return (
        <>
            <Count fact={fact} />
            <Box component="span" sx={{ display: 'inline-block', width: LATE, textAlign: 'left' }}>
                {!!overdue?.value && (
                    <FactMark fact={overdue} sx={{ minHeight: 28, px: '6px', ml: '4px', fontSize: '0.75rem', fontWeight: 600, color: dash.badText, '@media (pointer: coarse)': { minHeight: 40 } }}>
                        {overdue.value} {overdue.word}
                    </FactMark>
                )}
            </Box>
        </>
    );
}

const Count = ({ fact }: { fact: TeamFact }) => (
    <FactMark fact={fact} sx={{ ...hitSx, ...tonedSx(fact.tone) }}>
        <Figure value={fact.value} money={fact.money} />
    </FactMark>
);

/** What was won, and the same against the goal and everyone else's in one line. */
function WonMark({ fact, row: { won }, top, tight }: { fact: TeamFact; row: TeamRowDto; top: number; tight: string }) {
    return (
        <FactMark fact={fact} sx={{ ...hitSx, gap: `${BULLET_GAP}px`, [tight]: { flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', gap: '2px', minHeight: 40 } }}>
            <Figure value={fact.value} money sx={{ width: AMOUNT, textAlign: 'right', ...(fact.tone ? { color: dash.warnText, fontWeight: 600 } : {}), [tight]: { width: 'auto' } }} />
            {(fact.value > 0 || fact.target !== null) && (
                <Bullet value={fact.value} target={fact.target} expected={won?.expected} max={top} behind={fact.tone === 'warn'} hue="money" sx={{ width: 'var(--bullet)', [tight]: { width: SMALL_BULLET, height: 10 } }} />
            )}
        </FactMark>
    );
}
