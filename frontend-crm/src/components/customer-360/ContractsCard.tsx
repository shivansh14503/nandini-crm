'use client';

import { Box } from '@mui/material';
import { MoreButton, NoteChip } from '@/components/dashboards/kit/Card';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { TickBar } from '@/components/dashboards/kit/TickBar';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Contract360 } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { Aside, lateRowSx, listEndSx, listSx, Nothing, PAD, RecordTitle } from './kit';
import { dayText, joined } from './words';

const FIRST = 5;

/** How long it still runs, or since when it doesn't. */
function endText({ state, daysLeft }: Contract360): string | null {
    if (daysLeft === null) return null;
    if (state === 'ended') return `Ended ${plural(-daysLeft, 'day')} ago`;
    return daysLeft === 0 ? 'Today' : plural(daysLeft, 'day');
}

function Contract({ contract, today }: { contract: Contract360; today: string }) {
    const { id, title, serial, yearly, from, to, state, through, warn, quoted, visits } = contract;
    const ends = endText(contract);
    return (
        <Box component="li" sx={{ px: PAD, py: '12px', ...(warn ? lateRowSx : {}) }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', fontSize: '0.84rem', lineHeight: 1.5 }}>
                        <RecordTitle record={{ module: 'contracts', id }} sx={{ fontWeight: 600 }}>
                            {title}
                        </RecordTitle>
                        {quoted && <NoteChip label="Quoted" tip="A quotation for the next one was made" />}
                    </Box>
                    <Box sx={{ ...type.small, color: dash.ink2, overflowWrap: 'anywhere' }}>{joined(yearly !== null && `${exactMoney(yearly)} a year`, serial)}</Box>
                </Box>
                <Box sx={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '1px', whiteSpace: 'nowrap', ...tnum }}>
                    {state === 'upcoming' ? (
                        <Box sx={{ fontSize: '0.84rem', lineHeight: 1.5, color: dash.ink2 }}>Starts {dayText(from!, today)}</Box>
                    ) : warn ? (
                        <WarnChip>{ends}</WarnChip>
                    ) : (
                        <Box sx={{ fontSize: '0.84rem', lineHeight: 1.5, fontWeight: ends ? 600 : 400, color: ends ? dash.ink : dash.ink2 }}>{ends ?? 'No End Date'}</Box>
                    )}
                    {to && <Box sx={{ ...type.small, color: dash.ink2 }}>{dayText(to, today)}</Box>}
                </Box>
            </Box>
            {through !== null && (
                <Box aria-hidden sx={{ height: 5, mt: '9px', borderRadius: '3px', backgroundColor: dash.track, overflow: 'hidden' }}>
                    <Box sx={{ height: '100%', minWidth: 5, borderRadius: '3px', backgroundColor: warn ? dash.warn : dash.accent }} style={{ width: `${through * 100}%` }} />
                </Box>
            )}
            {visits && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', mt: '8px', ...type.small, color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                    <span>
                        Visits <Box component="strong" sx={{ fontWeight: 600, color: dash.ink }}>{fmtCount(visits.used)}</Box> of {fmtCount(visits.agreed)}
                    </span>
                    <TickBar share={visits.used / visits.agreed} height={18} sx={{ flex: 1 }} />
                </Box>
            )}
        </Box>
    );
}

/** The contracts that run or start later, and the ones that ended lately without a new one: the first to end on top. */
export function ContractsCard({ contracts, today }: { contracts: readonly Contract360[]; today: string }) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || contracts.length <= FIRST + 1 ? contracts : contracts.slice(0, FIRST);
    return (
        <PulseCard title="Contracts" aside={contracts.length > 0 && <Aside>Ends</Aside>}>
            {contracts.length === 0 && <Nothing>No contract runs today.</Nothing>}
            <Box component="ul" sx={listSx}>
                {shown.map((contract) => (
                    <Contract key={contract.id} contract={contract} today={today} />
                ))}
            </Box>
            {contracts.length > shown.length && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(contracts.length)}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
