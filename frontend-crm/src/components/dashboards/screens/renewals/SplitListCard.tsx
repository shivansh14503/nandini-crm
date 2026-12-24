'use client';

import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import type { RecordRowDto } from '@/types/dashboardScreens.types';
import type { ReportModule } from '@/types/report.types';
import { fmtCount } from '@/utils/formats';
import { Card, CARD_PAD, MoreButton } from '../../kit/Card';
import { Figure } from '../../kit/Figure';
import { exactMoney } from '../../kit/numbers';
import { RecordRows } from '../../records/RecordRows';
import { NoRows } from '../asked';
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
    /** What one record is, `contract`, and its module. */
    noun: string;
    module: ReportModule;
    total: Worth;
    /** What the total is made of, for its tooltip. */
    tip: string;
    /** A single one splits nothing, and isn't drawn. */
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

/** The rows up to where the answer, which holds the first few of every part, begins to leave some out. */
function unbroken<K extends string>(rows: readonly RecordRowDto[], parts: readonly MoneyPart<K>[], partOf: (row: RecordRowDto) => K | null): readonly RecordRowDto[] {
    const left = new Map(parts.map(({ key }) => [key, rows.filter((row) => partOf(row) === key).length]));
    const cut = new Set(parts.filter(({ key, count }) => left.get(key)! < count).map(({ key }) => key));
    const end = rows.findIndex((row) => {
        const part = partOf(row);
        if (!part) return false;
        left.set(part, left.get(part)! - 1);
        return cut.has(part) && left.get(part) === 0;
    });
    return end < 0 ? rows : rows.slice(0, end + 1);
}

/** An amount that can slip: how it is spread over a few parts in order, and its records, which a part narrows. */
export function SplitListCard<K extends string>({ title, noun, module, total, tip, parts, value, onChange, rows, partOf, limit, onAll, empty, Icon, asOf, today, stale }: SplitListCardProps<K>) {
    const picked = parts.find(({ key }) => key === value);
    const listed = picked ? rows.filter((row) => partOf(row) === picked.key) : unbroken(rows, parts, partOf);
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
                <NoRows of={[module]} Icon={Icon} title={empty} />
            ) : (
                <>
                    {parts.length > 1 && (
                        <Box sx={{ px: CARD_PAD }}>
                            <MoneySplit label={title} parts={parts} noun={noun} value={value} onChange={onChange} />
                        </Box>
                    )}
                    {count === 0 ? (
                        <NoRows of={[module]} part Icon={Icon} title={picked?.none ?? empty} />
                    ) : (
                        // Rows as tall as a narrow card's, so that two of these cards side by side line up.
                        <RecordRows key={value ?? 'all'} label={picked ? `${title}, ${picked.label}` : title} rows={shown} lead="owner" asOf={asOf} today={today} amounts sx={{ '& > ul > li:not([aria-hidden])': { minHeight: 61 } }} />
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
