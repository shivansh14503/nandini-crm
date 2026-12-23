'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import type { RecordField, SupportScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton, Segmented } from '../../kit/Card';
import { dash, tnum, type } from '../../kit/dash';
import { daysText } from '../../kit/numbers';
import { RankList } from '../../kit/RankList';
import { useStoredPick } from '../../kit/useStoredPick';
import { useDesk } from '../../records/desk';
import { ENOUGH } from './ticketQueue';

export interface TicketTopicsPanelProps {
    data: SupportScreenDto;
    stale: boolean;
    /** Rows before "Show all". */
    limit?: number;
}

const TOPICS = {
    natures: { label: 'Nature', field: 'nature', unset: 'No nature' },
    organizations: { label: 'Organization', field: 'organization', unset: 'No organization' },
    priorities: { label: 'Priority', field: 'priority', unset: 'No priority' },
} as const satisfies Record<string, { label: string; field: RecordField; unset: string }>;
type Topic = keyof typeof TOPICS;
const TOPIC_KEYS = Object.keys(TOPICS) as Topic[];

/** What the tickets opened in the period are about, who opened them, and how urgent they are. A row lists its tickets. */
export function TicketTopicsPanel({ data, stale, limit = 7 }: TicketTopicsPanelProps) {
    const desk = useDesk();
    // A topic that is the same for every ticket divides nothing.
    const topics = TOPIC_KEYS.filter((key) => data[key].length > 1);
    const [topic, setTopic] = useStoredPick('support-topic', topics.length ? topics : TOPIC_KEYS);
    /** The topic that was opened in full. */
    const [all, setAll] = useState<Topic | null>(null);
    const { period, day, opened } = data;
    const { field, unset } = TOPICS[topic];
    const rows = data[topic];
    // One hidden row is worth its place more than a button that says so.
    const shown = all === topic || rows.length <= limit + 1 ? rows : rows.slice(0, limit);
    // A long breakdown arrives without its tail: then the rows don't add up to all the tickets.
    const whole = rows.reduce((sum, row) => sum + row.value, 0) === opened.value;
    return (
        <Card title="What about" aside={<Box component="span" sx={{ ...type.label, ...tnum, color: dash.muted }}>{fmtCount(opened.value)} opened</Box>} stale={stale}>
            {topics.length > 1 && <Segmented label="By" items={topics.map((key) => ({ key, label: TOPICS[key].label }))} value={topic} onChange={setTopic} sx={{ mb: '8px', alignSelf: 'flex-start' }} />}
            <RankList
                rows={shown}
                total={opened.value < ENOUGH ? null : opened.value}
                limit={shown.length}
                unset={unset}
                empty="No tickets opened in this period"
                onPick={({ key, label }) => desk.show({ title: 'Opened tickets', set: 'opened-tickets', span: daysText({ from: period.from, to: period.to < day ? period.to : day }, day), where: [{ field, value: key, label: key ? label : unset }] })}
            />
            {rows.length > shown.length && (
                <MoreButton onClick={() => setAll(topic)} sx={{ ml: '-10px' }}>
                    {whole ? 'Show all' : 'Show the top'} {fmtCount(rows.length)}
                </MoreButton>
            )}
        </Card>
    );
}
