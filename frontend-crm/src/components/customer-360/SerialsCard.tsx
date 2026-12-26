'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { StateMark } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Serial360 } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { listEndSx, listSx, PAD, RecordTitle, twoLines } from './kit';
import { dayText } from './words';

const FIRST = 4;

/** A fact about a serial: its name over it. */
const Fact = ({ label, children, none = false }: { label: string; children: ReactNode; none?: boolean }) => (
    <Box sx={{ minWidth: 0 }}>
        <Box data-tip-cut sx={{ ...type.small, color: dash.ink2, ...twoLines }}>
            {label}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.8125rem', lineHeight: 1.5, color: none ? dash.ink2 : dash.ink, ...tnum }}>{children}</Box>
    </Box>
);

/** Every Tally serial of the customer: what it is for, which contracts cover it until when, and what was made for it. */
export function SerialsCard({ serials, today }: { serials: readonly Serial360[]; today: string }) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || serials.length <= FIRST + 1 ? serials : serials.slice(0, FIRST);
    return (
        <PulseCard title="Tally serials">
            <Box component="ul" sx={listSx}>
                {shown.map(({ serialNo, product, contracts, customizations }) => (
                    <Box component="li" key={serialNo} sx={{ px: PAD, py: '12px' }}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 10px', mb: '8px' }}>
                            <Box component="span" sx={{ fontFamily: 'monospace', fontSize: '0.84rem', fontWeight: 700, color: dash.ink, overflowWrap: 'anywhere' }}>
                                {serialNo}
                            </Box>
                            <Box component="span" sx={{ ...type.small, color: dash.ink2, overflowWrap: 'anywhere' }}>
                                {product}
                            </Box>
                        </Box>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))', gap: '8px 12px', alignItems: 'end' }}>
                            {contracts.map(({ id, title, to, warn }) => (
                                <Fact key={id} label={to ? `${title} until` : title}>
                                    {warn && <StateMark mark="attention" size={11} />}
                                    <RecordTitle record={{ module: 'contracts', id }}>{to ? dayText(to, today) : 'No End Date'}</RecordTitle>
                                </Fact>
                            ))}
                            {contracts.length === 0 && (
                                <Fact label="Contracts" none>
                                    None
                                </Fact>
                            )}
                            {customizations !== null && (
                                <Fact label="Customizations" none={!customizations}>
                                    {customizations ? fmtCount(customizations) : 'None'}
                                </Fact>
                            )}
                        </Box>
                    </Box>
                ))}
            </Box>
            {serials.length > shown.length && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(serials.length)}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
