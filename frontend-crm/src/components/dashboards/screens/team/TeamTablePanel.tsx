'use client';

import { useState } from 'react';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import { Box, InputAdornment, MenuItem, TextField } from '@mui/material';
import type { TeamFlag, TeamScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { pillFieldSx } from '../../filters/pill';
import { Card, CARD_PAD, MoreButton, Segmented } from '../../kit/Card';
import { dash, type Sx } from '../../kit/dash';
import { EmptyNote } from '../../kit/States';
import { DayLegend } from './DayCells';
import { SetGoals } from './SetGoals';
import { TeamBlocks } from './TeamBlocks';
import { COLUMN_FACES, goalOf, numberOf, roomFor, rowsOf, TEAM_COLUMNS, type TeamColumn, type TeamSort } from './teamFigures';
import { TEAM_FLAG_KEYS, TEAM_FLAGS } from './TeamMarks';
import { TeamTable } from './TeamTable';

export type { TeamColumn } from './teamFigures';

export interface TeamTablePanelProps {
    data: TeamScreenDto;
    stale: boolean;
    title: string;
    /** Only these columns, in this order; all of them without it. A column nobody has a figure for is left out by itself. */
    columns?: readonly TeamColumn[];
    /** Only the people with this problem; null = everyone. */
    flag?: TeamFlag | null;
    /** Shows the filter by problem in the card's heading. */
    onFlag?: (flag: TeamFlag | null) => void;
    /** The table is long and the page scrolls: its headings stay in sight under the app's bar. */
    docked?: boolean;
}

/** People before "Show all". */
const LIMIT = 10;

/**
 * Who is ahead, and who needs help: everyone's numbers side by side, the most of the first column on top, with what is
 * wrong named beside the person and marked on the number. A number lists its records.
 *
 * While the pointer is on the list its rows stay where they are, also when the numbers are read again.
 */
export function TeamTablePanel({ data, stale, title, columns, flag = null, onFlag, docked = false }: TeamTablePanelProps) {
    useDisplayFormats();
    const [picked, setPicked] = useState<TeamSort | null>(null);
    const [all, setAll] = useState(false);
    /** The numbers as they were when the pointer came onto the list; null = it isn't on it. */
    const [held, setHeld] = useState<TeamScreenDto | null>(null);

    const { people } = data;
    const shown = (columns ?? TEAM_COLUMNS).filter((column) => people.some((row) => numberOf(row, column) !== null));
    const sort: TeamSort = picked && (picked.by === 'name' || shown.includes(picked.by)) ? picked : { by: shown[0] ?? 'name', up: shown.length === 0 };
    const sortBy = (by: TeamSort['by']) => {
        setPicked({ by, up: sort.by === by ? !sort.up : by === 'name' });
        if (held) setHeld(data);
    };

    const rows = rowsOf(data, held, flag, sort);
    // One hidden person is worth their place more than a button that says so.
    const listed = all || rows.length <= LIMIT + 1 ? rows : rows.slice(0, LIMIT);

    const room = roomFor(shown);
    const narrow = `@container (max-width: ${room.table - 1}px)`;
    const inTable: Sx = { display: 'contents', [narrow]: { display: 'none' } };
    const inBlocks: Sx = { display: 'none', [narrow]: { display: 'block' } };
    const problems = TEAM_FLAG_KEYS.map((key) => ({ key, label: TEAM_FLAGS[key].label, count: people.filter(({ flags }) => flags.includes(key)).length, tip: TEAM_FLAGS[key].rule })).filter(({ count }) => count > 0);
    const filter = onFlag && people.length > 1 && problems.length > 0 && { label: 'Problem', items: [{ key: 'all' as const, label: 'Everyone' }, ...problems], value: flag ?? ('all' as const), onChange: (key: TeamFlag | 'all') => onFlag(key === 'all' ? null : key) };
    const list = { title, rows: listed, columns: shown, data, room, top: Math.max(1, ...people.flatMap(({ won }) => (won ? [won.value, goalOf(won)?.mark ?? 0] : []))) };

    return (
        <Card
            title={title}
            figure={fmtCount(people.length)}
            stale={stale}
            flush
            sx={{ containerType: 'inline-size' }}
            aside={
                <>
                    {shown.includes('days') && (
                        <Box sx={{ mr: '6px', [`@container (max-width: ${room.ease - 1}px)`]: { display: 'none' } }}>
                            <DayLegend silent={people.some(({ flags }) => flags.includes('silent'))} />
                        </Box>
                    )}
                    {filter && (
                        <Box sx={inTable}>
                            <Segmented {...filter} />
                        </Box>
                    )}
                    {onFlag && (
                        <Box sx={{ display: 'contents', '@container (max-width: 420px)': { '& .word': { display: 'none' } } }}>
                            <SetGoals />
                        </Box>
                    )}
                    {people.length > 1 && (
                        <Box sx={inBlocks}>
                            <SortPick columns={shown} by={sort.by} onPick={(by) => setPicked({ by, up: by === 'name' })} />
                        </Box>
                    )}
                </>
            }
        >
            {filter && (
                <Box sx={{ ...inBlocks, px: CARD_PAD, pb: '10px' }}>
                    <Segmented {...filter} sx={{ display: 'flex', '& > button': { flex: '1 1 auto', justifyContent: 'center', px: '6px' } }} />
                </Box>
            )}
            {rows.length ? (
                <Box onPointerEnter={(event) => event.pointerType === 'mouse' && setHeld(data)} onPointerLeave={() => setHeld(null)}>
                    <TeamTable {...list} sort={sort} onSort={sortBy} docked={docked} />
                    <TeamBlocks {...list} />
                </Box>
            ) : (
                <EmptyNote Icon={GroupsOutlinedIcon} title="Nobody with work in this period" />
            )}
            {rows.length > listed.length && (
                <MoreButton onClick={() => setAll(true)} sx={{ ml: { xs: '6px', md: '10px' } }}>
                    Show all {fmtCount(rows.length)}
                </MoreButton>
            )}
        </Card>
    );
}

/** What the people are ordered by, where no headings stand over the numbers: the most first. */
const SortPick = ({ columns, by, onPick }: { columns: readonly TeamColumn[]; by: TeamSort['by']; onPick: (by: TeamSort['by']) => void }) => (
    <TextField
        select
        size="small"
        value={by}
        onChange={(event) => onPick(event.target.value as TeamSort['by'])}
        sx={pillFieldSx}
        slotProps={{
            input: {
                startAdornment: (
                    <InputAdornment position="start">
                        <SwapVertIcon sx={{ fontSize: 17 }} />
                    </InputAdornment>
                ),
            },
            select: { MenuProps: { slotProps: { paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } } } } },
            htmlInput: { 'aria-label': 'Sort by' },
        }}
    >
        {([...columns, 'name'] as const).map((option) => (
            <MenuItem key={option} value={option} sx={{ fontSize: '0.8125rem', minHeight: 36 }}>
                {option === 'name' ? 'Name' : COLUMN_FACES[option].label}
            </MenuItem>
        ))}
    </TextField>
);
