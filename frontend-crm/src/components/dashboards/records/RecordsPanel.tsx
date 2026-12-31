'use client';

import { useState } from 'react';
import { useRecordsBehind } from '@/hooks/queries/useDashboardScreens';
import type { ScreenInput } from '@/types/dashboard.types';
import type { RecordsAsk } from './desk';
import { RecordsDrawer } from './RecordsDrawer';

export interface RecordsPanelProps {
    ask: RecordsAsk;
    /** The people, days and conditions the number was counted for. */
    input: ScreenInput;
    today: string;
    onClose: () => void;
}

/**
 * The records behind a number: exactly the ones it counts, a page at a time. What was pressed (a day, a stage, a person)
 * shows as chips that can be taken off again.
 */
export function RecordsPanel({ ask, input, today, onClose }: RecordsPanelProps) {
    const [days, setDays] = useState(ask.days ?? null);
    const [where, setWhere] = useState(ask.where ?? []);
    const records = useRecordsBehind({
        people: input.people,
        period: input.period,
        ...(input.records ? { records: input.records } : {}),
        set: ask.set,
        ...(days ? { from: days.from, to: days.to } : {}),
        ...(where.length ? { where: where.map(({ field, value }) => ({ field, value })) } : {}),
    });
    const chips = [
        ...(days ? [{ key: 'days', label: days.label, off: () => setDays(null) }] : []),
        ...where.map((test) => ({ key: test.field, label: test.label, off: () => setWhere(where.filter((other) => other !== test)) })),
    ];
    return <RecordsDrawer title={ask.title} span={days ? undefined : ask.span} chips={chips} records={records} today={today} onClose={onClose} />;
}
