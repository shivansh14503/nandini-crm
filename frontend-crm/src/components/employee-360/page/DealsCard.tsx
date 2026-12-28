'use client';

import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import { Box } from '@mui/material';
import { Aside, lateRowSx, listEndSx, listSx, PAD, RecordTitle } from '@/components/customer-360/kit';
import { joined } from '@/components/customer-360/words';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, type } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { EmptyNote } from '@/components/dashboards/kit/States';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Deals } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { BarRow, barListSx } from '../kit';

/** Quiet deals before "Show all". */
const FIRST = 3;

/** The open deals by stage, and the ones nothing happens on. */
export function DealsCard({ deals: { count, stages, quiet } }: { deals: Deals }) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || quiet.length <= FIRST + 1 ? quiet : quiet.slice(0, FIRST);
    const most = Math.max(...stages.map(({ amount }) => amount), 1);
    return (
        <PulseCard title="Open deals" aside={count > 0 && <Aside>{plural(count, 'deal')}</Aside>}>
            {count === 0 ? (
                <EmptyNote Icon={HandshakeOutlinedIcon} title="No open deals." />
            ) : (
                <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                    <Box component="ul" sx={barListSx}>
                        {stages.map(({ key, label, count: held, amount }) => (
                            <BarRow key={key} label={label} note={plural(held, 'deal')} figure={<Figure value={amount} money />} tip={`${exactMoney(amount)}\n${plural(held, 'opportunity', 'opportunities')} in ${label}`} share={amount / most} />
                        ))}
                    </Box>
                    {shown.length > 0 && (
                        <Box component="ul" aria-label="Deals where nothing happened for two weeks or longer" sx={listSx}>
                            {shown.map(({ id, open, title, organization, amount, days }) => (
                                <Box component="li" key={id} sx={{ display: 'flex', alignItems: 'center', gap: '12px', px: PAD, py: '8px', ...lateRowSx }}>
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Box sx={{ fontSize: '0.8125rem', lineHeight: 1.45 }}>
                                            {open ? (
                                                <RecordTitle record={{ module: 'opportunities', id }} sx={{ fontWeight: 600, color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' } }}>
                                                    {title ?? 'Opportunity'}
                                                </RecordTitle>
                                            ) : (
                                                <Box component="span" sx={{ color: dash.ink2 }}>An opportunity you can’t open</Box>
                                            )}
                                        </Box>
                                        <Box sx={{ ...type.small, color: dash.ink2, overflowWrap: 'anywhere' }}>{joined(organization, exactMoney(amount))}</Box>
                                    </Box>
                                    <WarnChip tip={`No change, activity, email or quotation on it,\nand no follow-up planned`}>{plural(days, 'day')} quiet</WarnChip>
                                </Box>
                            ))}
                        </Box>
                    )}
                    {quiet.length > shown.length && (
                        <Box sx={{ ...listEndSx, mt: 'auto' }}>
                            <MoreButton onClick={showAll}>Show all {fmtCount(quiet.length)} quiet</MoreButton>
                        </Box>
                    )}
                </Box>
            )}
        </PulseCard>
    );
}
