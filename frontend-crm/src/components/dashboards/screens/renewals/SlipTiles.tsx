'use client';

import type { ReactNode } from 'react';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import type { RenewalsScreenDto, RenewalWindowKey } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { TileRow } from '../../kit/Layout';
import { plural } from '../../kit/numbers';
import { StatTile, type StatTileProps } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';
import { contractsBehind, openSlipTiles, unbilledBehind, unvaluedText, worthOf, type SlipTile } from './renewalParts';

export interface SlipTilesProps {
    data: RenewalsScreenDto;
    stale: boolean;
    title: string;
    /** Which figures, in order. */
    tiles: readonly SlipTile[];
    /** What the list of contracts is narrowed to; null = nothing. */
    window: RenewalWindowKey | null;
    /** Left out where there is no list to narrow: then a figure opens the contracts it counts. */
    onWindow?: (window: RenewalWindowKey | null) => void;
}

const CONTRACTS: Readonly<Record<'ended' | 'd30', Pick<StatTileProps, 'label' | 'short' | 'Icon' | 'tip'> & { tone: 'bad' | 'warn' }>> = {
    ended: { label: 'Ended', Icon: EventBusyOutlinedIcon, tip: 'Contracts that ended in the last 90 days and aren’t marked Expired', tone: 'bad' },
    d30: { label: 'Ending in 30 days', short: 'Next 30 days', Icon: AutorenewOutlinedIcon, tip: 'Contracts that end today or in the next 30 days', tone: 'warn' },
};

/** The amounts that can slip. The first two narrow the list of contracts, the last opens its deals. */
export function SlipTiles({ data, stale, title, tiles, window, onWindow }: SlipTilesProps) {
    const desk = useDesk();
    const { contracts, unbilled, day } = data;
    const tileOf = (tile: SlipTile): ReactNode => {
        if (tile === 'unbilled') {
            if (!unbilled) return null;
            const older = unbilled.ages.find(({ key }) => key === 'older')?.count ?? 0;
            return (
                <StatTile
                    key={tile}
                    label="Not billed"
                    Icon={ReceiptLongOutlinedIcon}
                    value={unbilled.amount}
                    money
                    tone={older ? 'warn' : undefined}
                    note={older ? `${fmtCount(older)} over 30 days` : plural(unbilled.count, 'deal')}
                    tip={`${plural(unbilled.count, 'deal')}\nGrand Total minus what has been billed`}
                    onPress={unbilled.count ? () => desk.show(unbilledBehind()) : undefined}
                />
            );
        }
        const held = contracts?.windows.find(({ key }) => key === tile);
        if (!contracts || !held) return null;
        const { tone, tip, ...face } = CONTRACTS[tile];
        return (
            <StatTile
                key={tile}
                {...face}
                value={worthOf(held).amount ?? '—'}
                money
                tone={held.count ? tone : undefined}
                note={plural(held.count, 'contract')}
                tip={[tip, unvaluedText(held.unvalued)].filter(Boolean).join('\n')}
                {...(onWindow ? { pressed: window === tile, onPress: () => onWindow(window === tile ? null : tile) } : { onPress: held.count ? () => desk.show(contractsBehind(contracts.windows, tile, day)) : undefined })}
            />
        );
    };
    return (
        <TileRow title={title} stale={stale}>
            {openSlipTiles(data, tiles).map(tileOf)}
        </TileRow>
    );
}
