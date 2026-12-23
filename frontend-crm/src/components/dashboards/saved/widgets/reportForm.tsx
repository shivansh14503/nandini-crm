'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { ReportDrillMark, ReportResult, SummaryReportResult } from '@/types/report.types';
import { dash, focusRing, HOVER, plainButton, tint, tnum, type, type Sx } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import type { WidgetFrameProps } from './WidgetFrame';
import { plottedOf, shortText, wholeOf, type Plotted } from './reportPoints';

/** What the forms a report can take on a card have in common. */

/** What is asked of the records drawer (`ReportRecords`). */
export interface ReportAsk {
    /** The groups the records belong to, as the mark names them; none = all of the report's records. */
    marks: { mark: ReportDrillMark; label: string }[];
    /** What the mark says they come to, when it doesn't just count them. */
    worth?: { value: number; plotted: Plotted };
}

export interface ReportFormProps {
    /** The card around it. */
    frame: Omit<WidgetFrameProps, 'children' | 'figure' | 'flush'>;
    result: SummaryReportResult;
    /** The business day. */
    today: string;
    /** Lists the records behind a mark. */
    onOpen: (ask: ReportAsk) => void;
}

/** One figure for all of a report's records. */
export interface ReportTotal {
    value: number | null;
    count: number;
    plotted: Plotted;
}

export const totalOf = (result: ReportResult): ReportTotal =>
    result.kind === 'table' ? { value: result.total, count: result.total, plotted: plottedOf({ measures: [] }) } : { value: wholeOf(result), count: result.total.count, plotted: plottedOf(result) };

/** The records of a mark: how many there are is said by the drawer itself. */
export const askFor = (marks: ReportAsk['marks'], value: number | null, plotted: Plotted): ReportAsk => ({ marks, ...(value !== null && plotted.label !== 'Records' ? { worth: { value, plotted } } : {}) });

/** A figure of the report, as short as its place needs it; a dash where there is none. */
export const ReportFigure = ({ value, plotted, sx }: { value: number | null; plotted: Plotted; sx?: Sx }) =>
    value === null ? (
        <Box component="span" sx={{ ...sx, color: dash.muted, fontWeight: 400 }}>
            —
        </Box>
    ) : plotted.money || plotted.whole ? (
        <Figure value={value} money={plotted.money} sx={sx} />
    ) : (
        <Box component="span" sx={{ whiteSpace: 'nowrap', ...tnum, ...sx }}>
            {shortText(value, plotted)}
        </Box>
    );

/** The figure in a card's heading: the whole report's, or that of the mark being looked at with its name in front. */
export const Headline = ({ name, value, plotted }: { name?: string | null; value: number | null; plotted: Plotted }) => (
    <>
        {name && (
            <Box component="span" sx={{ mr: '6px', fontWeight: 600, color: dash.ink }}>
                {name}{' '}
            </Box>
        )}
        <ReportFigure value={value} plotted={plotted} />
    </>
);

/** Around one `ChartFrame`: it takes the height that is left on its card, so that beside a taller card it leaves no hole under itself. */
export const growSx: Sx = {
    '& [role="group"]': { flex: 1, display: 'flex', flexDirection: 'column' },
    // The plot; the labels under it keep their height.
    '& [role="group"] > :first-of-type': { flex: '1 0 auto', height: 'auto', minHeight: { xs: 190, md: 236 } },
};
export const Grow = ({ children }: { children: ReactNode }) => <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', ...growSx }}>{children}</Box>;

/** Around rows that stand in columns on a wide card. */
export const Wide = ({ children, sx }: { children: ReactNode; sx?: Sx }) => <Box sx={{ containerType: 'inline-size', minWidth: 0, ...sx }}>{children}</Box>;
/** Rows of a card as wide as the page stand in two or three columns: a name and its figure stay close enough to be read together. */
export const columnsSx: Sx = { columnGap: '36px', '& > li': { breakInside: 'avoid' }, '@container (min-width: 760px)': { columnCount: 2 }, '@container (min-width: 1180px)': { columnCount: 3 } };

/** A row that lists its records when it is pressed. */
export const rowSx: Sx = {
    ...plainButton,
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    width: '100%',
    minWidth: 0,
    px: '10px',
    borderRadius: '10px',
    ...type.body,
    transition: `background-color ${HOVER}`,
    '&:hover': { backgroundColor: tint(dash.accent, 6) },
    ...focusRing,
};
