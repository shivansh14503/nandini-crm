'use client';

import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import type { RenewalsScreenDto, RenewalWindowKey } from '@/types/dashboardScreens.types';
import { daysText } from '../../kit/numbers';
import { useDesk } from '../../records/desk';
import { allWindows, contractsBehind, unvaluedText, windowOf, windowParts, worthOf } from './renewalParts';
import { SplitListCard } from './SplitListCard';

export interface ContractsPanelProps {
    data: RenewalsScreenDto;
    stale: boolean;
    title: string;
    /** Only the contracts of this window; null = all four. */
    window: RenewalWindowKey | null;
    onWindow: (window: RenewalWindowKey | null) => void;
    /** Rows listed, as far as the answer holds them; the records panel has the rest. */
    limit: number;
}

/** Which contracts are about to end, or ended without being renewed: how much ends when, and the contracts by End Date. Of a time of the dashlet's own they are one list. */
export function ContractsPanel({ data, stale, title, window, onWindow, limit }: ContractsPanelProps) {
    const desk = useDesk();
    const { contracts, asOf, day } = data;
    if (!contracts) return null;
    const { windows, rows } = contracts;
    const all = allWindows(windows);
    const own = windows.some(({ key }) => key === 'own');
    return (
        <SplitListCard
            title={title}
            noun="contract"
            module="contracts"
            total={worthOf(all)}
            tip={[own ? `Contract Value by End Date: ${daysText(all, day)}` : 'Contract Value of what ended in the last 90 days or ends in the next 90', unvaluedText(all.unvalued)].filter(Boolean).join('\n')}
            parts={windowParts(windows, day)}
            value={window}
            onChange={onWindow}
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
