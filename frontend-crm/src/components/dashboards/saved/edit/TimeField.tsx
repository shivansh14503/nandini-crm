'use client';

import { useId, useState } from 'react';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Box, ButtonBase, MenuItem, TextField } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { usePeriodFields } from '@/hooks/queries/useDashboards';
import { runsDefinition, type DashboardFilters, type WidgetDto } from '@/types/dashboard.types';
import type { ReportDefinition } from '@/types/report.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { periodText } from '../../filters/dashboardFilters';
import { dash, ellipsis, HOVER, stillSx, tint, type } from '../../kit/dash';
import { DashletTimeMenu } from '../dashlet/DashletTimeMenu';
import { DASHLET_SPECS } from '../dashlet/specs';
import { timeOf } from '../dashlet/time';
import { usualDate } from './definitions';
import { Field } from './fields';

export interface TimeFieldProps {
    widget: WidgetDto;
    /** What it runs; null for a built-in dashlet, and while it isn't known. */
    definition: ReportDefinition | null;
    page: DashboardFilters | null;
    /** The page has a picker for its period. */
    picked: boolean;
    onChange: (part: Partial<WidgetDto>) => void;
}

/** The days a dashlet shows: the page's period or a time of its own, and the date of its records they are held against. */
export function TimeField({ widget, definition, page, picked, onChange }: TimeFieldProps) {
    const id = useId();
    const today = useBusinessToday();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { source, period, periodField } = widget;
    const time = timeOf(widget, page, today);
    const dates = usePeriodFields(runsDefinition(source) ? (widget.report?.module ?? null) : (time?.dated?.module ?? null)).data;
    if (!time) return null;

    // The page's period reaches what covers days; what shows how things stand now has only a time of its own.
    const follows = runsDefinition(source) || DASHLET_SPECS[source.widgetKey].time === 'period';
    const asPage = follows && !time.value && time.chosen === 'page';
    const holds = time.value ? periodText(time.value, today) : asPage && page ? periodText(page.period, today) : (time.choices.find(({ key }) => key === time.chosen)?.label ?? '');
    const usual = time.dated?.standard ?? (definition && dates ? usualDate(definition, dates) : null);
    const date = periodField ?? usual;
    // What a report goes by is only known once it has been read.
    const dated = Boolean(dates && dates.length > 1 && (definition || !runsDefinition(source)));
    return (
        <Field label="Time" id={id}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' }}>
                <ButtonBase
                    id={id}
                    onClick={(event) => setAnchor(event.currentTarget)}
                    aria-haspopup="dialog"
                    aria-expanded={Boolean(anchor)}
                    aria-label={`Time: ${holds}${asPage && picked ? ', as the page' : ''}`}
                    sx={{
                        justifyContent: 'flex-start',
                        gap: '8px',
                        width: '100%',
                        minHeight: 38,
                        pl: '12px',
                        pr: '8px',
                        borderRadius: '8px',
                        border: `1px solid ${anchor ? dash.accent : 'var(--mui-palette-border-strong)'}`,
                        backgroundColor: dash.card,
                        fontSize: '0.85rem',
                        color: dash.ink,
                        transition: `border-color ${HOVER}`,
                        '&:hover': { borderColor: 'var(--mui-palette-primary-main)' },
                        '&.Mui-focusVisible': { boxShadow: `0 0 0 3px ${tint(dash.accent, 22)}`, borderColor: dash.accent },
                        '@media (pointer: coarse)': { minHeight: 42 },
                        ...stillSx,
                    }}
                >
                    <CalendarMonthOutlinedIcon aria-hidden sx={{ fontSize: 18, color: dash.muted }} />
                    <Box component="span" sx={ellipsis}>
                        {holds}
                    </Box>
                    {asPage && picked && (
                        <Box component="span" sx={{ ...type.small, whiteSpace: 'nowrap' }}>
                            as the page
                        </Box>
                    )}
                    <ExpandMoreIcon aria-hidden sx={{ ml: 'auto', fontSize: 20, color: dash.muted }} />
                </ButtonBase>
                {dates && dated && (period ? period.preset !== 'all' : asPage && picked) && (
                    <TextField
                        select
                        size="small"
                        value={date && dates.some(({ key }) => key === date) ? date : ''}
                        onChange={(event) => onChange({ periodField: event.target.value || null })}
                        sx={inputSx}
                        slotProps={{ htmlInput: { 'aria-label': 'The date it goes by' }, select: { displayEmpty: true, renderValue: (key) => (key ? `By ${dates.find((option) => option.key === key)?.label}` : 'By dates of its own') } }}
                    >
                        {/* A report with a "next 90 days" of its own keeps it until a date is picked here. */}
                        {usual === null && <MenuItem value="">Dates of its own</MenuItem>}
                        {dates.map(({ key, label }) => (
                            <MenuItem key={key} value={key}>
                                {label}
                            </MenuItem>
                        ))}
                    </TextField>
                )}
            </Box>
            <DashletTimeMenu widget={widget} page={page} anchor={anchor} onSet={onChange} onClose={() => setAnchor(null)} />
        </Field>
    );
}
