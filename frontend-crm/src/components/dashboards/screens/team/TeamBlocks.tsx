'use client';

import { Box } from '@mui/material';
import type { TeamRowDto, TeamScreenDto } from '@/types/dashboardScreens.types';
import { Bullet } from '../../kit/Bullet';
import { CARD_PAD } from '../../kit/Card';
import { dash, ellipsis, type } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { shareText } from '../../kit/numbers';
import { DayCells } from './DayCells';
import { daysOf, factOf, type TeamColumn, type TeamFact, type TeamFactKey } from './teamFigures';
import { FactMark, TEAM_FLAGS, tonedSx } from './TeamMarks';
import type { TeamRowsProps } from './TeamTable';

/** The table's people on a card too narrow for its columns: a block each, side by side as long as they fit. */
export function TeamBlocks({ title, rows, columns, data, top, room }: TeamRowsProps) {
    return (
        <Box
            component="ul"
            aria-label={title}
            sx={{
                m: 0,
                p: 0,
                px: CARD_PAD,
                listStyle: 'none',
                display: 'none',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
                columnGap: '28px',
                [`@container (max-width: ${room.table - 1}px)`]: { display: 'grid' },
            }}
        >
            {rows.map((row) => (
                <PersonBlock key={row.person.username} row={row} columns={columns} data={data} top={top} />
            ))}
        </Box>
    );
}

/**
 * A person: their name and what they won, that against their goal, the rest of their numbers on one line, and their last
 * working days. A problem isn't named here, it marks its number.
 */
function PersonBlock({ row, columns, data, top }: { row: TeamRowDto; columns: readonly TeamColumn[]; data: TeamScreenDto; top: number }) {
    const { person } = row;
    const won = columns.includes('won') ? factOf(row, 'won', data) : null;
    const days = columns.includes('days') ? daysOf(row, data) : null;
    const facts = columns.flatMap((column): TeamFactKey[] => (column === 'won' || column === 'days' ? [] : column === 'tickets' ? ['tickets', 'late'] : [column])).flatMap((key) => factOf(row, key, data) ?? []);
    // A goal nobody has begun with is a problem too, though it counts nothing.
    const told = facts.filter(({ value, tone }) => value > 0 || tone);
    return (
        <Box component="li" sx={{ display: 'flex', flexDirection: 'column', gap: '6px', py: '12px', borderTop: `1px solid ${dash.line}`, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: 32 }}>
                <Box component="span" sx={{ ...type.body, fontWeight: 600, ...ellipsis }}>
                    {person.name}
                </Box>
                {person.away && (
                    <Box component="span" sx={{ ...type.small, flexShrink: 0 }}>
                        On leave
                    </Box>
                )}
                {won && (
                    <FactMark fact={won} sx={{ ml: 'auto', mr: '-8px', px: '8px', minHeight: 32, fontSize: '0.875rem', fontWeight: 600 }}>
                        <Figure value={won.value} money />
                    </FactMark>
                )}
            </Box>
            {won && (won.value > 0 || won.goal) && <Bullet value={won.value} target={won.goal?.mark ?? null} expected={won.goal?.pace} max={top} behind={won.tone === 'warn'} hue="money" height={12} />}
            {(won?.tone || told.length > 0) && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {won?.tone && won.goal && <FactPill fact={won} text={`${shareText(won.goal.actual, won.goal.target)} of goal`} />}
                    {told.map((fact) => (
                        <FactPill key={fact.ask.title} fact={fact} text={fact.tone === 'warn' && fact.goal ? `${fact.goal.actual} of ${fact.goal.target} ${fact.word}` : `${fact.value} ${fact.word}`} />
                    ))}
                </Box>
            )}
            {days && <DayCells wide name={person.name} days={days} />}
        </Box>
    );
}

/** A number with its word, in the colour and with the icon of its problem. */
function FactPill({ fact, text }: { fact: TeamFact; text: string }) {
    const { tone } = fact;
    const { Icon } = TEAM_FLAGS[tone === 'warn' ? 'behind' : 'overdue'];
    return (
        <FactMark
            fact={fact}
            sx={{
                gap: '4px',
                minHeight: 32,
                px: '8px',
                fontSize: '0.8125rem',
                fontWeight: 500,
                color: dash.ink2,
                backgroundColor: dash.soft,
                ...tonedSx(tone),
            }}
        >
            {tone && <Icon aria-hidden sx={{ fontSize: 14 }} />}
            {text}
        </FactMark>
    );
}
