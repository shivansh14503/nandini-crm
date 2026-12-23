'use client';

import { useState, type ReactNode } from 'react';
import type { ScreenInput } from '@/types/dashboard.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { DeskContext, useDesk, type RecordsAsk } from '../../records/desk';
import { RecordsPanel } from '../../records/RecordsPanel';

/**
 * Lists the records behind the numbers of one dashlet: for the people, days and conditions it was counted for (null = not
 * known yet). Everything else its rows and marks can do is the page's (`RecordsDesk`).
 */
export function PinnedDesk({ input, children }: { input: ScreenInput | null; children: ReactNode }) {
    const desk = useDesk();
    const today = useBusinessToday();
    const [panel, setPanel] = useState<{ ask: RecordsAsk; n: number } | null>(null);
    return (
        // A new number is a new panel, with its own chips.
        <DeskContext value={{ ...desk, show: (ask) => setPanel((before) => ({ ask, n: (before?.n ?? 0) + 1 })) }}>
            {children}
            {panel && input && <RecordsPanel key={panel.n} ask={panel.ask} input={input} today={today} onClose={() => setPanel(null)} />}
        </DeskContext>
    );
}
