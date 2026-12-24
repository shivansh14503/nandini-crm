'use client';

import { useCallback, useId, useMemo, useRef, useState } from 'react';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import { Box, TextField, useMediaQuery } from '@mui/material';
import { SaveActions } from '@/components/common/SaveActions';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useDashboardPeople } from '@/hooks/queries/useDashboards';
import { isReportSource, runsDefinition, sourceKey, WIDGET_SIZES, type DashboardFilters, type WidgetDto, type WidgetSize, type WidgetView } from '@/types/dashboard.types';
import type { ReportDefinition } from '@/types/report.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { canPickPeople } from '../../filters/PeoplePill';
import { dash, tint, type } from '../../kit/dash';
import { FailNote, Ghost } from '../../kit/States';
import { useReportOptions } from '../board/reportOptions';
import { WidthPicture } from '../board/WidthPicture';
import { DASHLET_SPECS } from '../dashlet/specs';
import { NAME_MAX } from '../dialogs/DetailsFields';
import { widgetName } from '../widgetFace';
import { BuiltInFields } from './BuiltInFields';
import { showing, takesPeople } from './changes';
import { DefinitionFields } from './DefinitionFields';
import { asMeant, backTo, ownWhat, type Origin } from './definitions';
import { Field, linkSx, Pictures, Section } from './fields';
import { PeopleField } from './PeopleField';
import { ShowsField, type Shown } from './ShowsField';
import { PANEL_SIDE, SidePanel } from './SidePanel';
import { TimeField } from './TimeField';

export interface DashletEditorProps {
    /** As it stands now, with everything changed so far. */
    widget: WidgetDto;
    isNew: boolean;
    /** It is set up for everybody in a role. */
    forRole: boolean;
    /** What "Same as the page" stands for; null = not known yet. */
    page: DashboardFilters | null;
    /** The page has a picker for them. */
    picks: { people: boolean; period: boolean };
    /** It stands beside the board instead of over it. */
    docked: boolean;
    dirty: boolean;
    saving: boolean;
    /** Why it couldn't be saved. */
    error: string | null;
    saveLabel: string;
    onChange: (part: Partial<WidgetDto>) => void;
    onSave: () => void;
    onCancel: () => void;
}

const WIDTH_NAMES: Readonly<Record<WidgetSize, string>> = { small: 'A third', medium: 'Half', wide: 'Two thirds', large: 'Whole row' };

/**
 * Sets up one dashlet: its name, what it shows and how, which records, days and people count, and its width. The card on
 * the board is the preview, so every change shows there at once; Save keeps them, Cancel takes them all back.
 */
export function DashletEditor({ widget, isNew, page, picks, docked, dirty, saving, error, saveLabel, onChange, onSave, onCancel }: DashletEditorProps) {
    const nameId = useId();
    const today = useBusinessToday();
    // With a keyboard one goes on from the name; on a touch screen its own keyboard would cover half of the panel.
    const keyboard = useMediaQuery('(pointer: fine)');
    const foot = useRef<HTMLDivElement>(null);
    const what = useRef<HTMLDivElement>(null);
    const people = useDashboardPeople().data;
    const reports = useReportOptions();
    /** The report its own copy was made from. */
    const [origin, setOrigin] = useState<Origin | null>(null);
    /** How often something else was picked to show: what was tried with the old one goes. `fresh`: it starts with the usual fields. */
    const [pick, setPick] = useState({ n: 0, fresh: isNew });
    /** Somebody gave it a width: a new one takes the width of what it shows until then. */
    const [sized, setSized] = useState(false);

    const { source, report } = widget;
    const option = isReportSource(source) ? reports.options.find(({ key }) => key === sourceKey(source)) : undefined;
    const standard = useMemo(() => (option?.source.kind === 'standard' ? asMeant(option.definition, today) : null), [option, today]);
    const definition: ReportDefinition | null = source.kind === 'own' ? source.definition : (standard ?? option?.definition ?? null);
    const records = source.kind === 'own' ? source.module : (option?.module ?? report?.module ?? null);

    const own = useCallback(
        (next: ReportDefinition, view: WidgetView) => {
            if (!records) return;
            if (!isReportSource(source) || !report) return onChange(ownWhat(records, next, view));
            // The copy goes on under the report's name.
            setOrigin({ source, report, title: widget.title });
            onChange({ ...ownWhat(records, next, view), title: widget.title ?? report.name });
        },
        [records, source, report, widget.title, onChange],
    );
    const show = ({ what, size, group }: Shown) => {
        setOrigin(null);
        setPick(({ n }) => ({ n: n + 1, fresh: group === 'Records' }));
        // A name the old one brought along would be wrong for the new one.
        onChange({ ...showing(widget, what, today), ...(origin && widget.title === origin.report.name ? { title: origin.title } : {}), ...(isNew && !sized ? { size } : {}) });
    };

    const backToReport = () => {
        if (!origin) return;
        onChange(backTo(origin, widget));
        setOrigin(null);
        setPick(({ n }) => ({ n: n + 1, fresh: false }));
        // The line it stood in is gone.
        what.current?.querySelector('input')?.focus();
    };

    const leave = () => {
        if (saving) return;
        const cancel = foot.current?.querySelector('button');
        // What was changed isn't thrown away by one key: that goes to Cancel first.
        if (dirty && cancel && document.activeElement !== cancel) cancel.focus();
        else onCancel();
    };

    const narrowsPeople = takesPeople(widget) && canPickPeople(people);
    const narrows = narrowsPeople || runsDefinition(source) || DASHLET_SPECS[source.widgetKey].time !== null;
    const narrowed = narrows && (
        <>
            <TimeField widget={widget} definition={definition} page={page} picked={picks.period} onChange={onChange} />
            {narrowsPeople && <PeopleField people={people} value={widget.people} page={page?.people ?? null} picked={picks.people} onChange={(next) => onChange({ people: next })} />}
        </>
    );
    return (
        <SidePanel
            title={isNew ? 'New dashlet' : 'Edit dashlet'}
            docked={docked}
            clear
            onLeave={leave}
            onClose={() => !saving && onCancel()}
            foot={
                <Box sx={{ px: PANEL_SIDE, pt: '12px', pb: 'calc(12px + env(safe-area-inset-bottom))', borderTop: `1px solid ${dash.line}`, display: 'grid', gap: '12px' }}>
                    {error && (
                        <Box role="alert" sx={{ px: '12px', py: '9px', display: 'flex', gap: '8px', borderRadius: '10px', ...type.label, color: dash.ink, overflowWrap: 'anywhere', backgroundColor: tint(dash.bad, 9) }}>
                            <ErrorOutlineIcon aria-hidden sx={{ fontSize: 18, flexShrink: 0, color: dash.badText }} />
                            {error}
                        </Box>
                    )}
                    <Box ref={foot} sx={{ display: 'flex' }}>
                        <SaveActions onSave={onSave} onCancel={onCancel} saving={saving} saveLabel={saveLabel} saveDisabled={!dirty && !isNew} />
                    </Box>
                </Box>
            }
        >
            <Box inert={saving} sx={{ px: PANEL_SIDE, py: '16px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' }}>
                <Field label="Name" id={nameId}>
                    <TextField
                        id={nameId}
                        fullWidth
                        size="small"
                        autoFocus={keyboard}
                        value={widget.title ?? ''}
                        placeholder={widgetName({ ...widget, title: null })}
                        onChange={(event) => onChange({ title: event.target.value || null })}
                        onBlur={() => widget.title !== null && widget.title !== widget.title.trim() && onChange({ title: widget.title.trim() || null })}
                        onKeyDown={(event) => event.key === 'Enter' && (dirty || isNew) && !saving && onSave()}
                        slotProps={{ htmlInput: { maxLength: NAME_MAX, autoComplete: 'off' } }}
                        sx={inputSx}
                    />
                </Field>
                <Box ref={what} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px' }}>
                    <ShowsField widget={widget} reports={reports} onPick={show} />
                    {origin && source.kind === 'own' && (
                        <Box role="status" sx={{ ...type.small, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '8px' }}>
                            Changed for this dashlet only
                            <Box
                                component="button"
                                type="button"
                                data-tip={origin.report.name}
                                onClick={backToReport}
                                sx={{ ...linkSx, minHeight: 32 }}
                            >
                                Use the report as it is
                            </Box>
                        </Box>
                    )}
                </Box>
                {source.kind === 'builtin' ? (
                    <BuiltInFields key={source.widgetKey} widget={widget} widgetKey={source.widgetKey} onChange={onChange}>
                        {narrowed}
                    </BuiltInFields>
                ) : records && definition ? (
                    <DefinitionFields key={pick.n} widget={widget} module={records} definition={definition} fresh={pick.fresh} onOwn={own} onChange={onChange}>
                        {narrowed}
                    </DefinitionFields>
                ) : reports.loading ? (
                    <Section title="Content">
                        {[64, 40, 40, 40].map((height, i) => (
                            <Ghost key={i} sx={{ height }} />
                        ))}
                    </Section>
                ) : (
                    reports.failed && <FailNote onRetry={reports.retry}>Couldn’t read this report.</FailNote>
                )}
                <Section>
                    {widget.under ? (
                        <Field label="Width">
                            <Box sx={type.label}>As wide as the one above it</Box>
                        </Field>
                    ) : (
                        <Pictures<WidgetSize>
                            label="Width"
                            value={widget.size}
                            onChange={(size) => {
                                setSized(true);
                                onChange({ size });
                            }}
                            items={WIDGET_SIZES.map(({ value }) => ({ value, label: WIDTH_NAMES[value], picture: <WidthPicture size={value} height={18} /> }))}
                        />
                    )}
                </Section>
            </Box>
        </SidePanel>
    );
}
