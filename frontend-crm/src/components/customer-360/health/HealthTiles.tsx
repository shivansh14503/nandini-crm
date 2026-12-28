import { Box } from '@mui/material';
import { dash, MORPH, staleSx, stillSx, surface, tnum, type } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { FigureTile, figureTilesSx } from '@/components/pulse/kit/FigureTile';
import { WarnChip } from '@/components/pulse/kit/marks';
import { HEALTH_LEVELS, type CustomerHealthDto } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { LEVEL_WORD } from '../words';
import { HealthMark, levelFill } from './HealthChip';

/** All customers, by how they are doing. */
function Customers({ total, counts }: Pick<CustomerHealthDto, 'total' | 'counts'>) {
    const levels = HEALTH_LEVELS.filter((level) => counts[level] > 0);
    return (
        <Box sx={{ minWidth: 0, p: { xs: '10px 14px', md: '14px 18px' }, backgroundColor: dash.card }}>
            <Box sx={{ ...type.label, minHeight: 22 }}>Customers</Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                <Box sx={{ ...type.value, fontSize: { xs: '1.375rem', md: '1.75rem' } }}>{fmtCount(total)}</Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box aria-hidden sx={{ display: 'flex', gap: '2px', height: 10 }}>
                        {levels.map((level) => (
                            <Box key={level} data-ink data-tip={`${LEVEL_WORD[level]}: ${plural(counts[level], 'customer')}`} sx={{ minWidth: 4, borderRadius: '2px', backgroundColor: levelFill(level), transition: `flex-grow ${MORPH}`, ...stillSx }} style={{ flex: `${counts[level]} 1 0` }} />
                        ))}
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', mt: '5px', fontSize: '0.75rem', color: dash.ink2, ...tnum }}>
                        {levels.map((level) => (
                            <Box key={level} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                                <HealthMark level={level} size={9} />
                                {LEVEL_WORD[level]}
                                <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                                    {fmtCount(counts[level])}
                                </Box>
                            </Box>
                        ))}
                    </Box>
                </Box>
            </Box>
        </Box>
    );
}

/** The numbers over all customers, or the chosen owner's. */
export const HealthTiles = ({ data: { total, counts, atRisk, ending, quiet }, stale }: { data: CustomerHealthDto; stale: boolean }) => (
    <Box component="section" aria-label="Numbers" sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
        <Box sx={{ ...figureTilesSx, borderRight: 0, '& > *': { flexGrow: 1, flexBasis: { xs: 'calc(50% - 1px)', sm: 'auto' } }, '& > *:first-of-type': { flexGrow: 3, flexBasis: { xs: '100%', lg: '340px' } } }}>
            <Customers total={total} counts={counts} />
            {atRisk !== null && <FigureTile label="Money at risk" value={atRisk ? <Figure value={atRisk} money /> : 'None'} note={atRisk > 0 && 'a year'} tip={`${exactMoney(atRisk)} a year\nContracts of the customers At risk that run, or ended and weren’t renewed`} />}
            {ending && (
                <FigureTile
                    label="Ending in 30 days"
                    value={ending.count ? fmtCount(ending.count) : 'None'}
                    note={ending.count > 0 && (ending.count === 1 ? 'contract' : 'contracts')}
                    aside={ending.notQuoted > 0 && <WarnChip>{fmtCount(ending.notQuoted)} not quoted</WarnChip>}
                    tip="Contracts that end within 30 days and aren’t renewed yet"
                    // The chip needs the width of a phone.
                    sx={{ order: { xs: 1, sm: 0 }, flexBasis: { xs: '100%', sm: 'auto' } }}
                />
            )}
            <FigureTile label="No talk for 30 days" value={quiet ? fmtCount(quiet) : 'None'} note={quiet > 0 && (quiet === 1 ? 'customer' : 'customers')} tip={'No call, meeting or visit where somebody was reached\nand no ticket by phone in the last 30 days'} />
        </Box>
    </Box>
);
