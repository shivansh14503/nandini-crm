'use client';

import { useId, useMemo } from 'react';
import { Autocomplete, Box, createFilterOptions, TextField } from '@mui/material';
import { keyedOption } from '@/components/common/keyedOption';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useWidgetLibrary } from '@/hooks/queries/useDashboards';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { getModuleColor } from '@/theme/moduleColors';
import { sourceKey, type WidgetDto, type WidgetSize } from '@/types/dashboard.types';
import { reportModuleColorKey } from '@/types/report.types';
import { dash, ellipsis, type } from '../../kit/dash';
import { defaultView, REPORT_GROUPS, reportKindText, reportOf, type ReportOptions } from '../board/reportOptions';
import { panelColor, panelShape, WidgetShape, type Shape } from '../board/WidgetShape';
import { widgetName } from '../widgetFace';
import { moduleName, ownWhat, type What } from './definitions';
import { Field } from './fields';
import { LIST_WIDTH, useOwnModules } from './newDashlet';
import { startTable } from './starts';

/** Something a dashlet can show. */
export interface Shown {
    key: string;
    group: string;
    name: string;
    /** Where it belongs, in a few words; the records of a module need none. */
    line: string;
    shape: Shape;
    color: string;
    what: What;
    /** The width it is made for. */
    size: WidgetSize;
}

/** Everything a dashlet of the viewer's can show, in groups: records of a module, the built-in dashlets, then the reports. */
function useShown({ options, loading }: ReportOptions): { shown: Shown[]; loading: boolean } {
    const modules = useOwnModules();
    const panels = useWidgetLibrary();
    const showsNumbers = useShowRecordNumber();
    const shown = useMemo(
        (): Shown[] => [
            ...modules.map((module): Shown => {
                const what = ownWhat(module, startTable(module, showsNumbers), 'list');
                return { key: sourceKey(what.source), group: 'Records', name: moduleName(module), line: '', shape: 'table', color: getModuleColor(reportModuleColorKey(module)).main, what, size: LIST_WIDTH };
            }),
            ...(panels.data ?? []).map((panel): Shown => {
                const source = { kind: 'builtin', widgetKey: panel.key } as const;
                return { key: sourceKey(source), group: 'Built-in', name: panel.name, line: panel.category, shape: panelShape(panel.key), color: panelColor(panel.key), what: { source, view: 'list', report: null, builtin: panel }, size: panel.defaultSize };
            }),
            // The server lists them in two parts; each group stays together.
            ...REPORT_GROUPS.flatMap((group) =>
                options
                    .filter((option) => option.group === group)
                    .map((option): Shown => ({ key: option.key, group, name: option.name, line: reportKindText(option), shape: option.shape ?? 'table', color: dash.accent, what: { source: option.source, view: defaultView(option), report: reportOf(option), builtin: null }, size: 'medium' })),
            ),
        ],
        [modules, panels.data, showsNumbers, options],
    );
    return { shown, loading: loading || panels.isLoading };
}

const search = createFilterOptions<Shown>({ stringify: ({ name, line, group }) => `${name} ${line} ${group}` });

export interface ShowsFieldProps {
    widget: WidgetDto;
    reports: ReportOptions;
    onPick: (shown: Shown) => void;
}

/** What a dashlet shows: records with a setup of their own, one of the built-in dashlets, or a report. */
export function ShowsField({ widget, reports, onPick }: ShowsFieldProps) {
    const id = useId();
    const { shown, loading } = useShown(reports);
    const picked = shown.find(({ key }) => key === sourceKey(widget.source));
    // A report that was deleted, or isn't open to the viewer's role any more, stays until another is picked.
    const gone = widget.report || widget.builtin ? widgetName({ ...widget, title: null }) : 'Not open to you any more';
    return (
        <Field label="Shows" id={id} tip={'Records of a module, a built-in dashlet or a report\nEveryone sees only the records their own role shows them'}>
            <Autocomplete
                id={id}
                size="small"
                options={shown}
                value={picked ?? null}
                loading={loading}
                filterOptions={search}
                groupBy={({ group }) => group}
                getOptionLabel={({ name }) => name}
                isOptionEqualToValue={(a, b) => a.key === b.key}
                // It always shows something: the cross only empties the box to search in.
                disableClearable={picked !== undefined}
                onChange={(_event, option) => option && onPick(option)}
                renderOption={(props, { key, name, line, shape, color }) =>
                    keyedOption(
                        props,
                        key,
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                            <WidgetShape shape={shape} color={color} sx={{ width: 26, height: 18 }} />
                            <Box sx={{ minWidth: 0 }}>
                                <Box sx={{ fontSize: '0.8125rem', overflowWrap: 'anywhere' }}>{name}</Box>
                                {line && <Box sx={{ ...type.small, ...ellipsis }}>{line}</Box>}
                            </Box>
                        </Box>,
                    )
                }
                renderInput={(params) => <TextField {...params} placeholder={loading ? 'Loading…' : gone} sx={inputSx} />}
            />
        </Field>
    );
}
