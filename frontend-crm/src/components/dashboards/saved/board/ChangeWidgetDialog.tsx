'use client';

import { useId, useState, type Key, type ReactNode } from 'react';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { Autocomplete, Box, MenuItem, TextField } from '@mui/material';
import { fieldLabelSx } from '@/components/reports/reportUi';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { usePeriodFields } from '@/hooks/queries/useDashboards';
import { sourceKey, WIDGET_SIZES, WIDGET_VIEWS, type WidgetDto, type WidgetSize, type WidgetView } from '@/types/dashboard.types';
import { dash, HOVER, plainButton, srOnly, stillSx, tint, type } from '../../kit/dash';
import { DialogFrame } from '../dialogs/DialogFrame';
import { defaultView, reportKindText, reportOf, useReportOptions, type ReportOption } from './reportOptions';
import { WidgetShape } from './WidgetShape';
import { WidthPicture } from './WidthPicture';

/** The two choices of the period picker that are no date field; one of those is `field:<key>`. */
const AUTO = 'auto';
const OFF = 'off';
const FIELD = 'field:';

const WIDTH_NAMES: Readonly<Record<WidgetSize, string>> = { small: 'A third', medium: 'Half', wide: 'Two thirds', large: 'Whole row' };

export interface ChangeWidgetDialogProps {
    widget: WidgetDto;
    onApply: (widget: WidgetDto) => void;
    onClose: () => void;
}

/** What a report widget shows and how: its report, the form it takes, its width, a title of its own, and the date the dashboard's period goes by. */
export function ChangeWidgetDialog({ widget, onApply, onClose }: ChangeWidgetDialogProps) {
    const id = useId();
    const { options, loading } = useReportOptions();
    const [key, setKey] = useState(sourceKey(widget.source));
    const [view, setView] = useState(widget.view);
    const [size, setSize] = useState(widget.size);
    const [title, setTitle] = useState(widget.title ?? '');
    const [period, setPeriod] = useState(!widget.followsPeriod ? OFF : widget.periodField ? `${FIELD}${widget.periodField}` : AUTO);

    const picked = options.find((option) => option.key === key) ?? null;
    // A report that was deleted or isn't shared any more stays while only the rest is changed.
    const missing = !picked && key === sourceKey(widget.source);
    const reportModule = picked?.module ?? widget.report?.module ?? null;
    const dates = usePeriodFields(reportModule);
    const field = period.startsWith(FIELD) ? period.slice(FIELD.length) : null;
    // A date the module doesn't have (any more) counts as Automatic; until its dates are read, the pick stands as it was.
    const goesBy = field && dates.data && !dates.data.some((date) => date.key === field) ? AUTO : period;

    const pick = (option: ReportOption | null) => {
        setKey(option?.key ?? '');
        if (!option) return;
        setView(defaultView(option));
        // Another module has other dates.
        if (option.module !== reportModule && field) setPeriod(AUTO);
    };
    const next: WidgetDto = {
        ...widget,
        source: picked?.source ?? widget.source,
        view,
        size,
        title: title.trim() || null,
        followsPeriod: goesBy !== OFF,
        periodField: goesBy.startsWith(FIELD) ? goesBy.slice(FIELD.length) : null,
        report: picked ? reportOf(picked) : widget.report,
    };
    const typed = key !== sourceKey(widget.source) || (['view', 'size', 'title', 'followsPeriod', 'periodField'] as const).some((part) => next[part] !== widget[part]);
    const kind = picked?.kind ?? widget.report?.kind;

    return (
        <DialogFrame title="Change widget" action="Apply" doing="Apply" busy={false} idle={!picked && !missing} typed={typed} width={520} onSubmit={() => onApply(next)} onClose={onClose}>
            <Box sx={{ display: 'grid', gap: '16px', pt: '2px' }}>
                <Box>
                    <Label id={`${id}-report`} tip={'Standard reports, and the saved ones you can open\nEveryone sees only the records their own role shows them'}>
                        Report
                    </Label>
                    <Autocomplete
                        id={`${id}-report`}
                        size="small"
                        options={options}
                        value={picked}
                        loading={loading}
                        groupBy={(option) => option.group}
                        getOptionLabel={(option) => option.name}
                        isOptionEqualToValue={(a, b) => a.key === b.key}
                        onChange={(_event, option) => pick(option)}
                        renderOption={(props, option) => {
                            const { key: optionKey, ...rest } = props as typeof props & { key: Key };
                            return (
                                <li key={optionKey} {...rest}>
                                    <Box sx={{ minWidth: 0 }}>
                                        <Box sx={{ fontSize: '0.8125rem', overflowWrap: 'anywhere' }}>{option.name}</Box>
                                        <Box sx={type.small}>{reportKindText(option)}</Box>
                                    </Box>
                                </li>
                            );
                        }}
                        renderInput={(params) => <TextField {...params} placeholder={loading ? (widget.report?.name ?? 'Loading…') : missing ? 'Report not available' : 'Pick a report'} sx={inputSx} />}
                    />
                </Box>
                <Pictures<WidgetView>
                    label="Show As"
                    tip={kind && `Number: ${kind === 'table' ? 'how many records the report finds' : 'the report’s first total, else how many records it finds'}`}
                    value={view}
                    onChange={setView}
                    items={WIDGET_VIEWS.map((item) => ({
                        ...item,
                        picture: <WidgetShape shape={item.value === 'chart' ? (picked?.shape ?? 'bars') : item.value === 'list' ? 'table' : 'number'} />,
                        off: item.value === 'chart' && picked && !picked.chart ? 'Nothing to chart in this report' : undefined,
                    }))}
                />
                <Pictures<WidgetSize> label="Width" value={size} onChange={setSize} items={WIDGET_SIZES.map((item) => ({ value: item.value, label: WIDTH_NAMES[item.value], picture: <WidthPicture size={item.value} height={18} /> }))} />
                <Box>
                    <Label id={`${id}-title`}>Title</Label>
                    <TextField id={`${id}-title`} fullWidth size="small" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={picked?.name ?? widget.report?.name ?? 'The report’s name'} slotProps={{ htmlInput: { maxLength: 120 } }} sx={inputSx} />
                </Box>
                <Box>
                    <Label id={`${id}-period`} tip={'The date the dashboard’s period goes by\nAutomatic: the date the report groups by, else the day a record was created. A report with a date condition of its own stays as it is.'}>
                        Dashboard Period
                    </Label>
                    <TextField id={`${id}-period`} select fullWidth size="small" value={goesBy} onChange={(event) => setPeriod(event.target.value)} sx={inputSx}>
                        <MenuItem value={AUTO}>Automatic</MenuItem>
                        {dates.data?.map((date) => (
                            <MenuItem key={date.key} value={`${FIELD}${date.key}`}>
                                By {date.label}
                            </MenuItem>
                        ))}
                        {field && !dates.data && <MenuItem value={period}>Loading…</MenuItem>}
                        <MenuItem value={OFF}>Don’t follow the period</MenuItem>
                    </TextField>
                </Box>
            </Box>
        </DialogFrame>
    );
}

/** A field's name over it; what needs more words is in the tooltip of the mark beside it. */
function Label({ id, tip, children }: { id: string; tip?: string; children: ReactNode }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 24 }}>
            <Box component="label" htmlFor={id} sx={{ ...fieldLabelSx, mb: 0 }}>
                {children}
            </Box>
            {tip && <Info tip={tip} />}
        </Box>
    );
}

const Info = ({ tip }: { tip: string }) => (
    <Box component="button" type="button" aria-label={tip.replace('\n', '. ')} data-tip={tip} sx={{ ...plainButton, width: 24, height: 24, display: 'grid', placeItems: 'center', borderRadius: '6px', color: dash.muted, cursor: 'help' }}>
        <InfoOutlinedIcon sx={{ fontSize: 15 }} />
    </Box>
);

interface PicturesProps<K extends string> {
    label: string;
    tip?: string;
    /** `off`: why it can't be picked. */
    items: readonly { value: K; label: string; picture: ReactNode; off?: string }[];
    value: K;
    onChange: (value: K) => void;
}

/** One of a few, each with a picture of what it looks like. */
function Pictures<K extends string>({ label, tip, items, value, onChange }: PicturesProps<K>) {
    const id = useId();
    return (
        <Box role="radiogroup" aria-labelledby={id}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 24 }}>
                <Box component="span" id={id} sx={{ ...fieldLabelSx, mb: 0 }}>
                    {label}
                </Box>
                {tip && <Info tip={tip} />}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: '8px' }}>
                {items.map((item) => {
                    const on = item.value === value;
                    return (
                        <Box
                            key={item.value}
                            component="label"
                            data-tip={item.off}
                            sx={{
                                position: 'relative',
                                display: 'grid',
                                justifyItems: 'center',
                                alignContent: 'center',
                                gap: '6px',
                                minHeight: 64,
                                px: '4px',
                                borderRadius: '10px',
                                border: `1px solid ${on ? dash.accent : dash.line}`,
                                backgroundColor: on ? tint(dash.accent, 8) : 'transparent',
                                color: on ? dash.accentText : dash.muted,
                                cursor: item.off ? 'default' : 'pointer',
                                opacity: item.off ? 0.45 : 1,
                                transition: `border-color ${HOVER}, background-color ${HOVER}`,
                                ...(on || item.off ? {} : { '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' } }),
                                '&:has(:focus-visible)': { boxShadow: `0 0 0 2px ${dash.card}, 0 0 0 4px ${tint(dash.accent, 70)}` },
                                ...stillSx,
                            }}
                        >
                            <Box component="input" type="radio" name={id} value={item.value} checked={on} disabled={Boolean(item.off)} onChange={() => onChange(item.value)} sx={srOnly} />
                            {item.picture}
                            <Box component="span" sx={{ ...type.small, fontWeight: 600, color: on ? dash.accentText : dash.ink2 }}>
                                {item.label}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
}
