'use client';

import { useState } from 'react';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import type { RenewalsScreenDto, RenewalWindowKey } from '@/types/dashboardScreens.types';
import { useDesk } from '../../records/desk';
import { allWindows, contractsBehind, unvaluedText, windowOf, windowParts, worthOf } from './renewalParts';
import { SplitListCard } from './SplitListCard';

export interface ContractsPanelProps {
    data: RenewalsScreenDto;
    stale: boolean;
    /** Only the contracts of this window; null = all four. Without `onWindow` the panel keeps the pick itself. */
    window?: RenewalWindowKey | null;
    onWindow?: (window: RenewalWindowKey | null) => void;
    /** Rows listed, at most 8; the records panel has the rest. */
    limit?: number;
}

/** Which contracts are about to end, or ended without being renewed: how much ends when, and the contracts by End Date. */
export function ContractsPanel({ data, stale, window: given = null, onWindow, limit = 6 }: ContractsPanelProps) {
    const desk = useDesk();
    const [own, setOwn] = useState<RenewalWindowKey | null>(null);
    const window = onWindow ? given : own;
    const { contracts, asOf, day } = data;
    if (!contracts) return null;
    const { windows, rows } = contracts;
    const all = allWindows(windows);
    return (
        <SplitListCard
            title="Contracts"
            noun="contract"
            total={worthOf(all)}
            tip={['Contract Value of what ended in the last 90 days or ends in the next 90', unvaluedText(all.unvalued)].filter(Boolean).join('\n')}
            parts={windowParts(windows, day)}
            value={window}
            onChange={onWindow ?? setOwn}
            rows={rows}
            partOf={(row) => windowOf(row, windows)}
            limit={limit}
            onAll={() => desk.show(contractsBehind(windows, window, day))}
            empty="Contracts that end within 90 days"
            Icon={EventRepeatOutlinedIcon}
            asOf={asOf}
            today={day}
            stale={stale}
        />
    );
}
