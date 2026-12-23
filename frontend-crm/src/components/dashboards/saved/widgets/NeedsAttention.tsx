'use client';

import { useState } from 'react';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { ROUTES } from '@/config/constants';
import { useAttention } from '@/hooks/queries/useDashboards';
import type { DashboardFilters } from '@/types/dashboard.types';
import type { AttentionKind } from '@/types/dashboardScreens.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { Card, MoreButton, Segmented, type Segment } from '../../kit/Card';
import { EmptyNote, FailNote } from '../../kit/States';
import { useDesk } from '../../records/desk';
import { RecordRows } from '../../records/RecordRows';
import { failureText } from '../../screens/ScreenGate';
import { MoreLink } from './MoreRows';
import { GhostRows, WidgetFrame } from './WidgetFrame';

interface KindFace {
    label: string;
    title: string;
    /** What is counted, exactly. */
    rule: string;
    none: string;
}

/** The problems by the names, and by the rules, the screens have for them. */
const KINDS: Readonly<Record<AttentionKind, KindFace>> = {
    tickets: { label: 'Tickets', title: 'Tickets late or due soon', rule: 'Past their deadline, at their SLA warning, or due within 24 hours', none: 'No ticket is late or due within 24 hours' },
    overdue: { label: 'Overdue', title: 'Overdue', rule: 'Activities and follow-ups due before today', none: 'Nothing is overdue' },
    approvals: { label: 'Approvals', title: 'Approvals', rule: 'They wait for your decision', none: 'Nothing waits for your approval' },
    deals: { label: 'Quiet', title: 'Quiet deals', rule: 'Open, untouched for 14 days, with nothing planned', none: 'Every open deal was touched in the last 14 days or has something planned' },
};

const LIMIT = 6;

/** What is slipping, kind by kind: tickets late or due soon, overdue work, approvals that wait for the viewer, and deals gone quiet. */
export function NeedsAttention({ title, filters }: { title: string; filters: DashboardFilters | null }) {
    useDisplayFormats();
    const desk = useDesk();
    const { data, error, isPlaceholderData, refetch } = useAttention(filters && filters.people);
    const [picked, setPicked] = useState<AttentionKind | null>(null);
    if (!data) return <WidgetFrame title={title}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read what needs attention.')}</FailNote> : <GhostRows rows={LIMIT} height={56} />}</WidgetFrame>;

    // Until one is picked, the first kind that has something.
    const shown = data.groups.find(({ kind }) => kind === picked) ?? data.groups.find(({ count }) => count > 0) ?? data.groups[0];
    if (!shown) {
        return (
            <WidgetFrame title={title}>
                <EmptyNote Icon={TaskAltIcon} title="What is slipping shows here" />
            </WidgetFrame>
        );
    }
    const { kind, set, count } = shown;
    const face = KINDS[kind];
    // One hidden row is worth its place more than a button that says so.
    const rows = shown.rows.slice(0, count === LIMIT + 1 ? count : LIMIT);
    const items = data.groups.map((group): Segment<AttentionKind> => ({ key: group.kind, label: KINDS[group.kind].label, count: group.count, tip: `${KINDS[group.kind].title}\n${KINDS[group.kind].rule}` }));
    const moreSx = { mx: { xs: '6px', md: '10px' } };
    return (
        <Card title={title} figure={items.length === 1 && count > 0 && fmtCount(count)} aside={items.length > 1 && <Segmented label={title} items={items} value={kind} onChange={setPicked} />} stale={isPlaceholderData} flush>
            {count === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={face.none} />
            ) : (
                <>
                    {/* An approval waits for the viewer: whose it is says nothing there. */}
                    <RecordRows key={kind} label={face.title} rows={rows} lead={kind === 'approvals' ? 'kind' : 'owner'} asOf={data.asOf} today={data.day} amounts={kind === 'deals'} />
                    {count > rows.length &&
                        (set ? (
                            <MoreButton onClick={() => desk.show({ title: face.title, set })} sx={moreSx}>
                                Show all {fmtCount(count)}
                            </MoreButton>
                        ) : (
                            <MoreLink href={ROUTES.APPROVALS} sx={moreSx}>
                                See all {fmtCount(count)}
                            </MoreLink>
                        ))}
                </>
            )}
        </Card>
    );
}
