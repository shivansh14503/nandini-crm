'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, hatch, tint, tnum, type } from '@/components/dashboards/kit/dash';
import { FailNote, GhostRows } from '@/components/dashboards/kit/States';
import { failureText } from '@/components/dashboards/kit/failureText';
import { ChoicePills } from '@/components/pulse/kit/ChoicePills';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { clockOf } from '@/components/pulse/kit/time';
import { MORE_EVENTS, useCustomerTimeline } from '@/hooks/queries/useCustomer360';
import type { TimelineItem360, TimelineKind } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { listEndSx, Nothing, PAD, RecordTile, RecordTitle, twoLines } from './kit';
import { dayText, eventText, quietText } from './words';

type Choice = TimelineKind | 'all';
const CHOICES: readonly { key: Choice; label: string }[] = [
    { key: 'all', label: 'Everything' },
    { key: 'talk', label: 'Calls and visits' },
    { key: 'email', label: 'Emails' },
    { key: 'ticket', label: 'Tickets' },
    { key: 'deal', label: 'Deals' },
    { key: 'project', label: 'Projects' },
];

/** What happened: when, on what, and by whom. On a phone the time stands at the end. */
function Event({ item, today }: { item: TimelineItem360; today: string }) {
    const { title, line } = eventText(item, today);
    const { event, module, id, at, allDay } = item;
    return (
        <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: '11px', px: PAD, py: '5px' }}>
            <Box component="time" dateTime={at} sx={{ order: { xs: 3, sm: 0 }, width: { sm: 62 }, flexShrink: 0, textAlign: 'right', fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                {allDay ? '' : clockOf(at)}
            </Box>
            <RecordTile module={module} type={event === 'activity' ? item.type : null} mail={event === 'email'} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ fontSize: '0.84rem', lineHeight: 1.4, color: dash.ink, ...twoLines }}>
                    {event === 'added' ? title : <RecordTitle record={{ module, id }}>{title}</RecordTitle>}
                </Box>
                {line && (
                    <Box data-tip-cut sx={{ ...type.small, color: dash.ink2, ...ellipsis }}>
                        {line}
                    </Box>
                )}
            </Box>
            {event === 'ticket_late' && <WarnChip>Late</WarnChip>}
        </Box>
    );
}

/** Days without anything, as long as it was. */
const Quiet = ({ children }: { children: string }) => (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: '12px', px: PAD, py: '14px', ...type.small, color: dash.ink2, whiteSpace: 'nowrap', '&::before, &::after': { content: '""', flex: 1, height: 8, backgroundImage: hatch(tint(dash.ink2, 30)), opacity: 0.6 } }}>
        {children}
    </Box>
);

const dayTitle = (day: string, today: string) => (day === today ? `Today, ${dayText(day, today)}` : dayText(day, today, true));

/** Everything that happened with the customer, day by day, the latest first. */
export function TimelineCard({ organizationId }: { organizationId: string }) {
    const [choice, setChoice] = useState<Choice>('all');
    const { data, error, isPlaceholderData, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useCustomerTimeline(organizationId, choice === 'all' ? null : choice);
    const last = data?.pages.at(-1);
    const items = data?.pages.flatMap((page) => page.items) ?? [];
    const today = last?.day ?? '';
    const kinds = CHOICES.filter(({ key }) => key === 'all' || key === choice || (last && last.counts[key] > 0));
    const left = last ? last.total - items.length : 0;
    // Without the emails, say, a week of emails would look quiet.
    const gapBefore = (i: number) => (choice === 'all' && !isPlaceholderData ? quietText(items[i].day, i ? items[i - 1].day : today) : null);
    return (
        <PulseCard title="Timeline" stale={isPlaceholderData}>
            {kinds.length > 2 && (
                <Box sx={{ px: PAD, py: '11px', borderBottom: `1px solid ${dash.line}` }}>
                    <ChoicePills label="Show" choices={kinds} value={choice} onChange={setChoice} />
                </Box>
            )}
            {error && !data && (
                <Box sx={{ p: PAD }}>
                    <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read the timeline.')}</FailNote>
                </Box>
            )}
            {!data && !error && <GhostRows rows={8} height={46} sx={{ px: PAD, py: '8px' }} />}
            {data && items.length === 0 && <Nothing>Nothing happened yet.</Nothing>}
            {items.length > 0 && (
                <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, py: '6px' }}>
                    {items.map((item, i) => {
                        const quiet = gapBefore(i);
                        return [
                            quiet && <Quiet key={`quiet:${item.key}`}>{quiet}</Quiet>,
                            item.day !== items[i - 1]?.day && (
                                <Box component="li" key={`day:${item.key}`} sx={{ px: PAD, pt: '10px', pb: '4px', fontSize: '0.75rem', fontWeight: 600, color: dash.ink2 }}>
                                    {dayTitle(item.day, today)}
                                </Box>
                            ),
                            <Event key={item.key} item={item} today={today} />,
                        ];
                    })}
                </Box>
            )}
            {hasNextPage && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={() => void fetchNextPage()}>{isFetchingNextPage ? 'Reading…' : left > MORE_EVENTS ? `Show ${MORE_EVENTS} more of ${fmtCount(last!.total)}` : `Show all ${fmtCount(last!.total)}`}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
