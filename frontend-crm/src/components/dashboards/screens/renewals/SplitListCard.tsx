'use client';

import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import type { RecordRowDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, CARD_PAD, MoreButton } from '../../kit/Card';
import { Figure } from '../../kit/Figure';
import { exactMoney } from '../../kit/numbers';
import { EmptyNote } from '../../kit/States';
import { RecordRows } from '../../records/RecordRows';
import { MoneySplit, type MoneyPart } from './MoneySplit';
import type { Worth } from './renewalParts';

/** `34 · ₹55.8L`: how many, and what they come to. */
export const WorthText = ({ count, amount }: Worth) => (
    <>
        {fmtCount(count)} · {amount === null ? '—' : <Figure value={amount} money />}
    </>
);

export interface SplitListCardProps<K extends string> {
    title: string;
    /** What one record is: `contract`. */
    noun: string;
    total: Worth;
    /** What the total is made of, for its tooltip. */
    tip: string;
    parts: readonly MoneyPart<K>[];
    /** The part the list is narrowed to; null = all of them. */
    value: K | null;
    onChange: (key: K | null) => void;
    /** The first records of every part, in the order of the list. */
    rows: readonly RecordRowDto[];
    partOf: (row: RecordRowDto) => K | null;
    /** Rows listed; the records panel has the rest. */
    limit: number;
    /** Opens all the records of what is listed. */
    onAll: () => void;
    /** What will show here once there is something. */
    empty: string;
    Icon: SvgIconComponent;
    asOf: string;
    today: string;
    stale: boolean;
}

/** An amount that can slip: how it is spread over a few parts in order, and its records, which a part narrows. */
export function SplitListCard<K extends string>({ title, noun, total, tip, parts, value, onChange, rows, partOf, limit, onAll, empty, Icon, asOf, today, stale }: SplitListCardProps<K>) {
    const picked = parts.find(({ key }) => key === value);
    const listed = picked ? rows.filter((row) => partOf(row) === picked.key) : rows;
    const { count } = picked ?? total;
    // One hidden row is worth its place more than a button that says so.
    const shown = count <= limit + 1 && listed.length === count ? listed : listed.slice(0, limit);
    return (
        <Card
            title={title}
            figure={
                total.count > 0 && (
                    <span data-tip={`${total.amount === null ? '—' : exactMoney(total.amount)}\n${tip}`}>
                        <WorthText {...total} />
                    </span>
                )
            }
            stale={stale}
            flush
        >
            {total.count === 0 ? (
                <EmptyNote Icon={Icon} title={empty} />
            ) : (
                <>
                    <Box sx={{ px: CARD_PAD }}>
                        <MoneySplit label={title} parts={parts} noun={noun} value={value} onChange={onChange} />
                    </Box>
                    {count === 0 ? (
                        <EmptyNote Icon={Icon} title={picked?.none ?? empty} />
                    ) : (
                        // Rows as tall as a narrow card's, so that two of these cards side by side line up.
                        <RecordRows key={value ?? 'all'} label={picked ? `${title}, ${picked.label}` : title} rows={shown} lead="owner" asOf={asOf} today={today} amounts sx={{ '& > ul > li': { minHeight: 61 } }} />
                    )}
                    {count > shown.length && (
                        <MoreButton onClick={onAll} sx={{ mx: { xs: '6px', md: '10px' } }}>
                            Show all {fmtCount(count)}
                        </MoreButton>
                    )}
                </>
            )}
        </Card>
    );
}
