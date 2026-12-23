'use client';

import { useState, type ReactNode } from 'react';
import type { DashboardFilters } from '@/types/dashboard.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { DeskContext, useDesk, type RecordsAsk } from '../../records/desk';
import { RecordsPanel } from '../../records/RecordsPanel';

/**
 * For a widget that counts other people or days than the page: the records behind its numbers are listed under the same
 * people and days. Everything else its rows and marks can do stays the page's.
 */
export function PinnedDesk({ filters, children }: { filters: DashboardFilters; children: ReactNode }) {
    const desk = useDesk();
    const today = useBusinessToday();
    const [panel, setPanel] = useState<{ ask: RecordsAsk; n: number } | null>(null);
    return (
        // A new number is a new panel, with its own chips.
        <DeskContext value={{ ...desk, show: (ask) => setPanel((before) => ({ ask, n: (before?.n ?? 0) + 1 })) }}>
            {children}
            {panel && <RecordsPanel key={panel.n} ask={panel.ask} filters={filters} today={today} onClose={() => setPanel(null)} />}
        </DeskContext>
    );
}
