'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { listEndSx } from '@/components/customer-360/kit';
import { LegendItem, MoreButton } from '@/components/dashboards/kit/Card';
import { dash } from '@/components/dashboards/kit/dash';
import { exactWait, plural, shareText, shortWait } from '@/components/dashboards/kit/numbers';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Product, Topic } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { BarRow, barListSx, MarkSwatch } from '../kit';

/** What somebody is good at, beside the others of their team. */

/** Clearly behind the others: ten points of a hundred less won, or a quarter longer to solve. */
const POINTS_BEHIND = 10;
const TIMES_SLOWER = 1.25;

/** Rows before "Show all": the ones they do most. */
const FIRST = 6;

interface SkillCardProps<Row extends { others: number | null }> {
    title: string;
    period: string;
    rows: readonly Row[];
    children: (row: Row) => ReactNode;
}

function SkillCard<Row extends { others: number | null }>({ title, period, rows, children }: SkillCardProps<Row>) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    return (
        <PulseCard
            title={title}
            aside={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', '& > *': { color: dash.ink2 } }}>
                    <Box component="span" sx={{ fontSize: '0.75rem' }}>{period}</Box>
                    {rows.some(({ others }) => others !== null) && <LegendItem mark={<MarkSwatch />}>Team</LegendItem>}
                </Box>
            }
        >
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <Box component="ul" sx={barListSx}>
                    {shown.map(children)}
                </Box>
                {rows.length > shown.length && (
                    <Box sx={{ ...listEndSx, mt: 'auto' }}>
                        <MoreButton onClick={showAll}>Show all {fmtCount(rows.length)}</MoreButton>
                    </Box>
                )}
            </Box>
        </PulseCard>
    );
}

/** How many of the deals of each product they won. */
export const ProductsCard = ({ products }: { products: readonly Product[] }) => (
    <SkillCard title="Deals won, by product" period="12 months" rows={products}>
        {({ key, label, won, closed, others }) => {
            const share = (100 * won) / closed;
            return (
                <BarRow
                    key={key}
                    label={label}
                    note={`${fmtCount(won)} of ${fmtCount(closed)}`}
                    figure={shareText(won, closed)}
                    tip={`${fmtCount(won)} won of ${plural(closed, 'closed deal')}${others === null ? '' : `\nOthers of the team win ${Math.round(others)}%`}`}
                    share={share / 100}
                    mark={others === null ? null : others / 100}
                    behind={others !== null && others - share > POINTS_BEHIND}
                />
            );
        }}
    </SkillCard>
);

/** How long their tickets of each topic take. */
export function TopicsCard({ topics }: { topics: readonly Topic[] }) {
    const most = Math.max(...topics.flatMap(({ minutes, others }) => [minutes, others ?? 0]), 1);
    return (
        <SkillCard title="Time to solve, by topic" period="90 days" rows={topics}>
            {({ key, label, solved, minutes, others }) => (
                <BarRow
                    key={key}
                    label={label}
                    note={`${fmtCount(solved)} solved`}
                    figure={shortWait(minutes)}
                    tip={`${exactWait(minutes)} from opened to closed, as a rule, in business hours\n${plural(solved, 'ticket')} solved${others === null ? '' : `\nOthers of the team: ${exactWait(others)}`}`}
                    share={minutes / most}
                    mark={others === null ? null : others / most}
                    behind={others !== null && minutes > TIMES_SLOWER * others}
                />
            )}
        </SkillCard>
    );
}
