'use client';

import { Box } from '@mui/material';
import type { SupportScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton, Segmented } from '../../kit/Card';
import { dash, staleSx, tnum, type } from '../../kit/dash';
import { daysText, untilToday } from '../../kit/numbers';
import { RankList } from '../../kit/RankList';
import { useShowAll } from '../../kit/useShowAll';
import { useStoredPick } from '../../kit/useStoredPick';
import { useDesk } from '../../records/desk';
import { useAsked, useNothing } from '../asked';
import { ENOUGH, TICKET_TOPIC_KEYS, TICKET_TOPICS, type TicketTopic } from './ticketQueue';

export interface TicketTopicsPanelProps {
    data: SupportScreenDto;
    stale: boolean;
    title: string;
    /** The one thing the tickets are told apart by; null = it can be picked on the card. */
    topic: TicketTopic | null;
    /** Rows before "Show all". */
    limit: number;
}

/** What the tickets opened in the period are about, who opened them, and how urgent they are. A row lists its tickets. */
export function TicketTopicsPanel({ data, stale, title, topic: own, limit }: TicketTopicsPanelProps) {
    const desk = useDesk();
    // A topic that is the same for every ticket divides nothing.
    const topics = TICKET_TOPIC_KEYS.filter((key) => data[key].length > 1);
    const [picked, setPicked] = useStoredPick('support-topic', topics.length ? topics : TICKET_TOPIC_KEYS);
    const topic = own ?? picked;
    const [all, showAll] = useShowAll(limit, topic);
    const nothing = useNothing();
    const days = useAsked()?.period;
    const { period, day, opened } = data;
    const { label: by, field, unset } = TICKET_TOPICS[topic];
    const rows = data[topic];
    // One hidden row is worth its place more than a button that says so.
    const shown = all || rows.length <= limit + 1 ? rows : rows.slice(0, limit);
    // A long breakdown arrives without its tail: then the rows don't add up to all the tickets.
    const whole = rows.reduce((sum, row) => sum + row.value, 0) === opened.value;
    return (
        <Card title={title} figure={own && by} aside={<Box component="span" sx={{ ...type.label, ...tnum, color: dash.muted, ...staleSx(stale) }}>{fmtCount(opened.value)} opened</Box>} stale={stale}>
            {!own && topics.length > 1 && <Segmented label="By" items={topics.map((key) => ({ key, label: TICKET_TOPICS[key].label }))} value={topic} onChange={setPicked} sx={{ mb: '8px', alignSelf: 'flex-start' }} />}
            <RankList
                rows={shown}
                total={opened.value < ENOUGH ? null : opened.value}
                limit={shown.length}
                unset={unset}
                empty={nothing(['tickets'], { days }) ?? 'No tickets opened in this period'}
                onPick={({ key, label }) => desk.show({ title: 'Opened tickets', set: 'opened-tickets', span: daysText(untilToday(period, day), day), where: [{ field, value: key, label: key ? label : unset }] })}
            />
            {rows.length > shown.length && (
                <MoreButton onClick={showAll} sx={{ ml: '-10px' }}>
                    {whole ? 'Show all' : 'Show the top'} {fmtCount(rows.length)}
                </MoreButton>
            )}
        </Card>
    );
}
