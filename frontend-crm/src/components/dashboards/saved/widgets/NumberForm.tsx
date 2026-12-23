'use client';

import { Box } from '@mui/material';
import type { PeriodRange } from '@/types/dashboard.types';
import { fmtNumber, useDisplayFormats } from '@/utils/formats';
import { dash, focusRing, HOVER, plainButton, tint, type } from '../../kit/dash';
import { Delta } from '../../kit/Delta';
import { daysText, plural } from '../../kit/numbers';
import { Sparkline } from '../../kit/Sparkline';
import { askFor, ReportFigure, type ReportFormProps, type ReportTotal } from './reportForm';
import { exactText } from './reportPoints';
import { WidgetFrame } from './WidgetFrame';

export interface NumberFormProps extends Omit<ReportFormProps, 'result'> {
    total: ReportTotal;
    /** What the figure counts. */
    label: string;
    /** The same over the days it is compared with. */
    before?: { total: ReportTotal; days: PeriodRange } | null;
    /** How it came about, a value per day (week, month…) of the period; null = none. */
    history?: readonly (number | null)[] | null;
}

/** One figure, what it counts, and how it changed. Whether more of it is good nobody has said, so the change is grey. */
export function NumberForm({ frame, total, label, before = null, history = null, today, onOpen }: NumberFormProps) {
    useDisplayFormats();
    const { value, count, plotted } = total;
    const said = value === null ? 'none' : exactText(value, plotted);
    const counted = plural(count, 'record');
    return (
        <WidgetFrame {...frame}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: '10px' }}>
                <Box
                    component="button"
                    type="button"
                    disabled={count === 0}
                    onClick={() => onOpen(askFor([], value, plotted))}
                    aria-label={`${label}: ${said}`}
                    data-tip={plotted.whole ? undefined : `${said}\n${counted}`}
                    sx={{ ...plainButton, mx: '-8px', px: '8px', borderRadius: '10px', transition: `background-color ${HOVER}`, '&:disabled': { cursor: 'default' }, '&:not(:disabled):hover': { backgroundColor: tint(dash.accent, 7) }, ...focusRing }}
                >
                    <ReportFigure value={value} plotted={plotted} sx={type.value} />
                </Box>
                {before && value !== null && <Change value={value} before={before} today={today} />}
            </Box>
            <Box sx={{ ...type.label, color: dash.muted, overflowWrap: 'anywhere' }}>{label}</Box>
            {history && <Sparkline values={history} color={dash.prev} height={34} sx={{ mt: 'auto', pt: '12px' }} />}
        </WidgetFrame>
    );
}

/** The change against the days before; those days and their figure are in its tooltip. */
function Change({ value, before: { total, days }, today }: { value: number; before: NonNullable<NumberFormProps['before']>; today: string }) {
    const { value: was, count, plotted } = total;
    const against = daysText(days, today);
    if (was === null) return null;
    // A change from a handful of records says nothing; `Delta` then writes what it was, which it can only do in whole numbers.
    const base = plotted.whole ? undefined : count;
    if (plotted.money || Number.isInteger(was)) return <Delta value={value} previous={was} money={plotted.money} more="neutral" against={against} brief base={base} />;
    const text = fmtNumber(was, { maxDecimals: 2 });
    return (
        <Box component="span" data-tip={`${text}\n${against}`} sx={type.small}>
            was {text}
        </Box>
    );
}
