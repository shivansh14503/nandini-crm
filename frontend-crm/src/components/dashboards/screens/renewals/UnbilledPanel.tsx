'use client';

import { useState } from 'react';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import type { RenewalsScreenDto, UnbilledAge } from '@/types/dashboardScreens.types';
import { useDesk } from '../../records/desk';
import { ageOf, ageParts, unbilledBehind, worthOf } from './renewalParts';
import { SplitListCard } from './SplitListCard';

export interface UnbilledPanelProps {
    data: RenewalsScreenDto;
    stale: boolean;
    title: string;
    /** Rows listed, as far as the answer holds them; the records panel has the rest. */
    limit: number;
}

/** What was sold and not billed yet: how long it has been waiting, and the deals with the most left to bill. */
export function UnbilledPanel({ data, stale, title, limit }: UnbilledPanelProps) {
    const desk = useDesk();
    const [age, setAge] = useState<UnbilledAge | null>(null);
    const { unbilled, asOf, day } = data;
    if (!unbilled) return null;
    const parts = ageParts(unbilled.ages);
    return (
        <SplitListCard
            title={title}
            noun="deal"
            module="opportunities"
            total={worthOf(unbilled)}
            tip="Grand Total minus what has been billed"
            parts={parts}
            value={age}
            onChange={setAge}
            rows={unbilled.rows}
            partOf={(row) => ageOf(row, day)}
            limit={limit}
            onAll={() => desk.show(unbilledBehind(parts.find(({ key }) => key === age)))}
            empty="Won deals that still have to be billed"
            Icon={ReceiptLongOutlinedIcon}
            asOf={asOf}
            today={day}
            stale={stale}
        />
    );
}
