'use client';

import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import { Box } from '@mui/material';
import type { BucketUnit } from '@/types/dashboardScreens.types';
import { dash, tint } from '../../kit/dash';

const UNITS: Readonly<Record<BucketUnit, string>> = { day: 'days', week: 'weeks', month: 'months', year: 'years' };

/** More tickets come in than go out, bar after bar. The rule is in its tooltip. It takes no more height than the line of text it stands in. */
export const GrowingChip = ({ unit }: { unit: BucketUnit }) => (
    <Box
        component="span"
        data-tip={`More opened than closed in each of the last three ${UNITS[unit]}`}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', height: 20, my: '-2px', px: '7px', borderRadius: '7px', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap', color: dash.warnText, backgroundColor: tint(dash.warn, 15) }}
    >
        <TrendingUpIcon aria-hidden sx={{ fontSize: 14 }} />
        Growing
    </Box>
);
