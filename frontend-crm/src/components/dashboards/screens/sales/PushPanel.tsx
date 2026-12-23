'use client';

import { useState } from 'react';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import type { RecordListDto, SalesScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton, Segmented, type Segment } from '../../kit/Card';
import { EmptyNote } from '../../kit/States';
import { useDesk } from '../../records/desk';
import { RecordRows } from '../../records/RecordRows';

export interface PushPanelProps {
    data: Pick<SalesScreenDto, 'quiet' | 'expiring' | 'asOf' | 'day'>;
    stale: boolean;
    /** Rows listed, at most 8; the records panel has the rest. */
    limit?: number;
}

const LISTS = {
    quiet: { label: 'Quiet', title: 'Quiet deals', set: 'quiet-deals', tip: 'Quiet deals\nOpen, untouched for 14 days, with nothing planned', none: 'Every open deal was touched in the last 14 days or has something planned' },
    expiring: { label: 'Expiring', title: 'Expiring quotations', set: 'expiring-quotes', tip: 'Expiring quotations\nOpen, and valid until a day of this week or the last', none: 'No open quotation ends within a week' },
} as const;
type ListKey = keyof typeof LISTS;

/** What is about to slip away: deals nobody has touched for two weeks, and quotations that expire this week. Each row can be called or planned from here. */
export function PushPanel({ data, stale, limit = 6 }: PushPanelProps) {
    const desk = useDesk();
    const [picked, setPicked] = useState<ListKey | null>(null);
    const lists = (Object.keys(LISTS) as ListKey[]).flatMap((key): { key: ListKey; list: RecordListDto }[] => (data[key] ? [{ key, list: data[key] }] : []));
    // Until one is picked, the first that has something.
    const shown = lists.find(({ key }) => key === picked) ?? lists.find(({ list }) => list.count > 0) ?? lists[0];
    if (!shown) return null;
    const { key, list } = shown;
    const { title, set, none } = LISTS[key];
    const items = lists.map((other): Segment<ListKey> => ({ key: other.key, label: LISTS[other.key].label, count: other.list.count, tip: LISTS[other.key].tip }));
    return (
        <Card title={lists.length > 1 ? 'Needs a push' : title} figure={lists.length > 1 ? undefined : fmtCount(list.count)} aside={lists.length > 1 && <Segmented label="Needs a push" items={items} value={key} onChange={setPicked} />} stale={stale} flush>
            {list.count === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={none} />
            ) : (
                <>
                    <RecordRows key={key} label={title} rows={list.rows.slice(0, limit)} lead="owner" asOf={data.asOf} today={data.day} amounts />
                    {list.count > limit && (
                        <MoreButton onClick={() => desk.show({ title, set })} sx={{ mx: { xs: '6px', md: '10px' } }}>
                            Show all {fmtCount(list.count)}
                        </MoreButton>
                    )}
                </>
            )}
        </Card>
    );
}
