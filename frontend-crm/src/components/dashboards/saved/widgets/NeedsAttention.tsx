'use client';

import { useState } from 'react';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box } from '@mui/material';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import { useAttention } from '@/hooks/queries/useDashboards';
import type { AttentionKind, DashboardFilters, MyDayRow, MyDayTone } from '@/types/dashboard.types';
import type { RecordRowDto, RecordSetKey, RowAction, RowState, RowTone } from '@/types/dashboardScreens.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { Card, CARD_PAD, MoreButton, Segmented, type Segment } from '../../kit/Card';
import { type } from '../../kit/dash';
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
    /** How its rows stand. */
    state: RowState;
    /** All of them: a list over the page, or a page of their own. Without either only the first ones can be shown. */
    set?: RecordSetKey;
    page?: string;
}

const KINDS: Readonly<Record<AttentionKind, KindFace>> = {
    tickets: { label: 'Tickets', title: 'Tickets', rule: 'Past their SLA limit, or close to it', none: 'No ticket is close to its SLA limit', state: 'due' },
    followups: { label: 'Missed', title: 'Missed follow-ups', rule: 'Activities and follow-ups due before today', none: 'No follow-up was missed', state: 'late', set: 'overdue-work' },
    approvals: { label: 'Approvals', title: 'Approvals', rule: 'They wait for your decision', none: 'Nothing waits for your approval', state: 'waits', page: ROUTES.APPROVALS },
    deals: { label: 'Quiet', title: 'Quiet deals', rule: 'Open, untouched for 14 days, with nothing planned', none: 'Every open deal was touched in the last 14 days or has something planned', state: 'quiet', set: 'quiet-deals' },
};

const TONES: Readonly<Record<MyDayTone, RowTone>> = { danger: 'bad', warning: 'warn', default: 'plain', done: 'plain' };

const LIMIT = 6;

/** What is slipping, kind by kind: tickets near their SLA limit, missed follow-ups, approvals that wait for the viewer, and deals gone quiet. */
export function NeedsAttention({ title, filters }: { title: string; filters: DashboardFilters | null }) {
    useDisplayFormats();
    const desk = useDesk();
    const { can } = usePermissions();
    const { data, error, dataUpdatedAt, isPlaceholderData, refetch } = useAttention(filters && filters.people);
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
    const { kind, count } = shown;
    const face = KINDS[kind];
    // The first of what can be done about it. An activity that may not be changed doesn't say so here: it is opened first.
    const actionOf = (module: MyDayRow['module']): RowAction[] => {
        if (kind === 'approvals') return ['review'];
        if (kind === 'followups') return module !== 'activities' && module !== 'approvals' && can(module, 'edit') ? ['followup'] : [];
        return can('activities', 'create') ? ['plan'] : [];
    };
    const rows = shown.rows.map(
        ({ key, module, recordId, title: name, subtitle, at, day, tone }): RecordRowDto => ({
            key,
            module,
            id: recordId,
            title: name,
            detail: subtitle || null,
            type: null,
            owner: null,
            amount: null,
            at,
            day,
            state: kind === 'tickets' && tone === 'danger' ? 'late' : face.state,
            tone: TONES[tone],
            contact: null,
            actions: actionOf(module),
        }),
    );
    const { set, page } = face;
    const reached = set || page ? (count === LIMIT + 1 ? count : LIMIT) : rows.length;
    const listed = rows.slice(0, reached);
    const items = data.groups.map((group): Segment<AttentionKind> => ({ key: group.kind, label: KINDS[group.kind].label, count: group.count, tip: `${KINDS[group.kind].title}\n${KINDS[group.kind].rule}` }));
    const moreSx = { mx: { xs: '6px', md: '10px' } };
    return (
        <Card title={title} figure={items.length === 1 && count > 0 && fmtCount(count)} aside={items.length > 1 && <Segmented label={title} items={items} value={kind} onChange={setPicked} />} stale={isPlaceholderData} flush>
            {count === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={face.none} />
            ) : (
                <>
                    <RecordRows key={kind} label={face.title} rows={listed} lead="kind" asOf={new Date(dataUpdatedAt).toISOString()} today={data.day} />
                    {count > listed.length &&
                        (set ? (
                            <MoreButton onClick={() => desk.show({ title: face.title, set })} sx={moreSx}>
                                Show all {fmtCount(count)}
                            </MoreButton>
                        ) : page ? (
                            <MoreLink href={page} sx={moreSx}>
                                See all {fmtCount(count)}
                            </MoreLink>
                        ) : (
                            <Box sx={{ ...type.small, px: CARD_PAD, py: '10px' }}>
                                {fmtCount(listed.length)} of {fmtCount(count)}
                            </Box>
                        ))}
                </>
            )}
        </Card>
    );
}
