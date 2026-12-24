'use client';

import { useState } from 'react';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import type { SalesScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { periodText } from '../../filters/dashboardFilters';
import { Card, MoreButton, Segmented, type Segment } from '../../kit/Card';
import { useDesk } from '../../records/desk';
import { RecordRows } from '../../records/RecordRows';
import { NoRows, useAsked } from '../asked';
import { inSentence } from '../nothing';
import { openPushLists, type PushList } from './salesMetrics';

export interface PushPanelProps {
    data: Pick<SalesScreenDto, 'quiet' | 'expiring' | 'asOf' | 'day'>;
    stale: boolean;
    title: string;
    /** Which lists, in order. */
    lists: readonly PushList[];
    /** Rows listed, as far as the answer holds them; the records panel has the rest. */
    limit: number;
}

const FACES = {
    quiet: { label: 'Quiet', title: 'Quiet deals', set: 'quiet-deals', module: 'opportunities', rule: 'Open, untouched for 14 days, with nothing planned', none: 'Every open deal was touched in the last 14 days or has something planned' },
    expiring: { label: 'Expiring', title: 'Expiring quotations', set: 'expiring-quotes', module: 'quotations', rule: 'Open, and valid until a day of this week or the last', none: 'No open quotation ends within a week' },
} as const satisfies Record<PushList, object>;

/** What is about to slip away: deals nobody has touched for two weeks, and quotations that expire this week, or on days of the dashlet's own. Each row can be called or planned from here. */
export function PushPanel({ data, stale, title, lists, limit }: PushPanelProps) {
    const desk = useDesk();
    const [picked, setPicked] = useState<PushList | null>(null);
    const today = useBusinessToday();
    const own = useAsked()?.records?.quotations?.within;
    /** What a list holds. A time of its own by Valid Until takes the place of the week. */
    const ruleOf = (key: PushList) => (key === 'expiring' && own?.field === 'validUntil' ? `Open, by Valid Until: ${inSentence(own.period, periodText(own.period, today))}` : FACES[key].rule);
    const open = openPushLists(data, lists).flatMap((key) => (data[key] ? [{ key, list: data[key] }] : []));
    // Until one is picked, the first that has something.
    const shown = open.find(({ key }) => key === picked) ?? open.find(({ list }) => list.count > 0) ?? open[0];
    if (!shown) return null;
    const { key, list } = shown;
    const face = FACES[key];
    const several = open.length > 1;
    const items = open.map((other): Segment<PushList> => ({ key: other.key, label: FACES[other.key].label, count: other.list.count, tip: `${FACES[other.key].title}\n${ruleOf(other.key)}` }));
    // One hidden row is worth its place more than a button that says so.
    const rows = list.rows.slice(0, list.count === limit + 1 ? list.count : limit);
    return (
        <Card title={title} figure={several ? undefined : `${face.title} · ${fmtCount(list.count)}`} aside={several && <Segmented label={title} items={items} value={key} onChange={setPicked} stale={stale} />} stale={stale} flush>
            {list.count === 0 ? (
                <NoRows of={[face.module]} Icon={TaskAltIcon} title={face.none} />
            ) : (
                <>
                    <RecordRows key={key} label={face.title} rows={rows} lead="owner" asOf={data.asOf} today={data.day} amounts />
                    {list.count > rows.length && (
                        <MoreButton onClick={() => desk.show({ title: face.title, set: face.set })} sx={{ mx: { xs: '6px', md: '10px' } }}>
                            Show all {fmtCount(list.count)}
                        </MoreButton>
                    )}
                </>
            )}
        </Card>
    );
}
