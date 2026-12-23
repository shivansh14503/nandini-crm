'use client';

import { useState } from 'react';
import Link from 'next/link';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { RenewalsScreenDto, RenewalWindowKey } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { staleSx } from '../../kit/dash';
import { Columns, TileRow } from '../../kit/Layout';
import { plural } from '../../kit/numbers';
import { EmptyNote, GhostCard } from '../../kit/States';
import { StatTile, type StatTileProps } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';
import { ScreenGate, type ScreenProps } from '../ScreenGate';
import { ContractsPanel } from './ContractsPanel';
import { allWindows, peopleLists, unbilledBehind, unvaluedText, worthOf } from './renewalParts';
import { RenewalMonthsPanel } from './RenewalMonthsPanel';
import { RenewalPeoplePanel } from './RenewalPeoplePanel';
import { UnbilledPanel } from './UnbilledPanel';

/**
 * Renewals: what money is about to slip?
 *
 * Layout: monitor. The amounts that can slip, then the two lists they are made of, each under a bar that splits it by time
 * and narrows it; below them the year ahead, and whose it is. How things stand now: there is no period to pick.
 */
export function RenewalsScreen({ filters }: ScreenProps) {
    return (
        <ScreenGate screen="renewals" input={filters && { people: filters.people }} ghost={<RenewalsGhost />} empty={<NothingYet />}>
            {(data, stale) => <Renewals data={data} stale={stale} team={filters?.people.kind === 'team'} />}
        </ScreenGate>
    );
}

/** Rows of the two lists: as many in both, so their cards end together, and few when one of them is short. */
const rowsOf = (contracts: number, deals: number) => Math.min(7, Math.max(4, Math.min(contracts, deals)));
/** Rows of the only list, and how tall a chart beside it is to end with it: 61 px a row, 38 for the button under them. */
const ONLY_ROWS = 6;
const chartBeside = (count: number) => Math.max(262, 26 + (count > ONLY_ROWS + 1 ? 61 * ONLY_ROWS + 38 : 61 * count));

interface RenewalsProps {
    data: RenewalsScreenDto;
    stale: boolean;
    /** Narrowed to the viewer's team, where there still are people to compare; there aren't for one person. */
    team: boolean;
}

/** What the role doesn't list is left out, and the other cards take its place. */
function Renewals({ data, stale, team }: RenewalsProps) {
    const { canRecord } = usePermissions();
    const [window, setWindow] = useState<RenewalWindowKey | null>(null);
    const { contracts, unbilled } = data;
    const lists = data.narrowed && !team ? [] : peopleLists(data, (module, username) => canRecord(module, 'view', { assignedTo: username }));
    const people = lists.length > 0 && <RenewalPeoplePanel data={data} lists={lists} stale={stale} limit={contracts ? undefined : 12} />;
    if (!contracts) {
        // One tile would only repeat the heading of the list.
        return (
            <Columns parts={people ? [8, 4] : [1]}>
                <UnbilledPanel data={data} stale={stale} limit={8} />
                {people}
            </Columns>
        );
    }
    const { count } = allWindows(contracts.windows);
    const limit = unbilled ? rowsOf(count, unbilled.count) : ONLY_ROWS;
    const list = <ContractsPanel data={data} stale={stale} window={window} onWindow={setWindow} limit={limit} />;
    const beside = !unbilled && !people;
    const months = <RenewalMonthsPanel data={data} stale={stale} height={beside ? chartBeside(count) : undefined} />;
    return (
        <>
            <SlipTiles data={data} stale={stale} window={window} onWindow={setWindow} />
            {unbilled || beside ? (
                <Columns parts={[7, 5]}>
                    {list}
                    {unbilled ? <UnbilledPanel data={data} stale={stale} limit={limit} /> : months}
                </Columns>
            ) : (
                list
            )}
            {!beside && (
                <Columns parts={people ? [8, 4] : [1]}>
                    {months}
                    {people}
                </Columns>
            )}
        </>
    );
}

interface SlipTilesProps extends Omit<RenewalsProps, 'team'> {
    window: RenewalWindowKey | null;
    onWindow: (window: RenewalWindowKey | null) => void;
}

/** The amounts that can slip. The first two narrow the list of contracts, the last opens its deals. */
function SlipTiles({ data: { contracts, unbilled }, stale, window, onWindow }: SlipTilesProps) {
    const desk = useDesk();
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    const windowTile = (key: RenewalWindowKey, tone: 'bad' | 'warn', face: Pick<StatTileProps, 'label' | 'Icon' | 'tip'>) => {
        const held = contracts?.windows.find((other) => other.key === key);
        return (
            held && (
                <StatTile
                    {...face}
                    value={worthOf(held).amount ?? '—'}
                    money
                    tone={held.count ? tone : undefined}
                    note={plural(held.count, 'contract')}
                    tip={[face.tip, unvaluedText(held.unvalued)].filter(Boolean).join('\n')}
                    pressed={window === key}
                    onPress={() => onWindow(window === key ? null : key)}
                />
            )
        );
    };
    const older = unbilled?.ages.find(({ key }) => key === 'older')?.count ?? 0;
    return (
        <Box sx={staleSx(stale)}>
            <TileRow count={unbilled ? 3 : 2} label="About to slip">
                {windowTile('ended', 'bad', { label: 'Ended', Icon: EventBusyOutlinedIcon, tip: 'Contracts that ended in the last 90 days and aren’t marked Expired' })}
                {/* Half a phone is too narrow for the whole name. */}
                {windowTile('d30', 'warn', { label: phone ? 'Next 30 days' : 'Ending in 30 days', Icon: AutorenewOutlinedIcon, tip: 'Contracts that end today or in the next 30 days' })}
                {unbilled && (
                    <StatTile
                        label="Not billed"
                        Icon={ReceiptLongOutlinedIcon}
                        value={unbilled.amount}
                        money
                        tone={older ? 'warn' : undefined}
                        note={older ? `${fmtCount(older)} over 30 days` : plural(unbilled.count, 'deal')}
                        tip={`${plural(unbilled.count, 'deal')}\nGrand Total minus what has been billed`}
                        onPress={unbilled.count ? () => desk.show(unbilledBehind()) : undefined}
                    />
                )}
            </TileRow>
        </Box>
    );
}

/** The shapes of what the role will see. */
function RenewalsGhost() {
    const { canList, level } = usePermissions();
    const [contracts, deals] = [canList('contracts'), canList('opportunities')];
    const chart = <GhostCard height={380} />;
    if (!contracts) return <GhostCard height={640} rows={8} />;
    return (
        <>
            <TileRow count={deals ? 3 : 2} label="Loading">
                <GhostCard height={114} />
                <GhostCard height={114} />
                {deals && <GhostCard height={114} />}
            </TileRow>
            <Columns parts={[7, 5]}>
                <GhostCard height={deals ? 610 : 380} rows={deals ? 8 : 5} />
                {deals ? <GhostCard height={610} rows={8} /> : chart}
            </Columns>
            {deals &&
                (level('contracts', 'view') === 'own' ? (
                    chart
                ) : (
                    <Columns parts={[8, 4]}>
                        {chart}
                        <GhostCard height={380} rows={6} />
                    </Columns>
                ))}
        </>
    );
}

function NothingYet() {
    const { can, canList } = usePermissions();
    const what = !canList('opportunities') ? 'Contracts that are about to end' : !canList('contracts') ? 'Deals still to bill' : 'Contracts that end and deals still to bill';
    return (
        <EmptyNote Icon={AutorenewOutlinedIcon} title={`${what}, before they slip`} sx={{ textWrap: 'balance' }}>
            {can('contracts', 'create') && (
                <Button component={Link} href={ROUTES.CONTRACT_NEW} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    New contract
                </Button>
            )}
        </EmptyNote>
    );
}
