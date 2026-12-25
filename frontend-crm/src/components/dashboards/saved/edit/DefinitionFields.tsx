'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Box, MenuItem, TextField } from '@mui/material';
import { ReportModuleTree } from '@/components/reports/ReportModuleTree';
import { conditionPaths, pathsShown } from '@/components/reports/reportPaths';
import { ChartSetup, FieldPicker, SummarySetup, TableSetup } from '@/components/reports/ReportSetupPanel';
import { catalogWithTotals, CHILD_TOTALS_GROUP, resolveTotals } from '@/components/reports/reportTotalRules';
import type { ConditionBuilderField } from '@/components/settings/conditions/ConditionBuilder';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { useReportCatalog, useReportLinks } from '@/hooks/queries/useReports';
import { isReportSource, type WidgetDto, type WidgetView } from '@/types/dashboard.types';
import { MEASURE_FNS, type MeasureFn, type ReportCatalog, type ReportDefinition, type ReportKind, type ReportModule, type SummaryDefinition } from '@/types/report.types';
import { Segmented } from '../../kit/Card';
import type { Sx } from '../../kit/dash';
import { FailNote, Ghost } from '../../kit/States';
import { shapeOf } from '../board/reportOptions';
import { WidgetShape } from '../board/WidgetShape';
import { ConditionsField } from './ConditionsField';
import { chartFormsOf, drawnBy, onForm, setupFor, type Setups } from './definitions';
import { Field, Fold, Pictures, Section } from './fields';
import { RowsField } from './RowsField';
import { startSummary, startTable } from './starts';

export interface DefinitionFieldsProps {
    widget: WidgetDto;
    module: ReportModule;
    /** What it runs: the report's, or its own. */
    definition: ReportDefinition;
    /** It was put together a moment ago from the usual fields, which a company may have taken off its form. */
    fresh: boolean;
    /** Runs another definition from now on, which is the dashlet's own. */
    onOwn: (definition: ReportDefinition, view: WidgetView) => void;
    /** Something is typed that isn't handed on yet. */
    onTyping: (on: boolean) => void;
    onChange: (part: Partial<WidgetDto>) => void;
    /** Its time and its people. */
    children: ReactNode;
}

const ROWS_OF = [
    { key: 'table', label: 'Record' },
    { key: 'summary', label: 'Group' },
] as const satisfies readonly { key: ReportKind; label: string }[];

/** The report builder's pieces under each other; its small buttons get the room a finger needs. */
const piecesSx: Sx = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px', '@media (pointer: coarse)': { '& .MuiIconButton-sizeSmall': { width: 36, height: 36 } } };

/**
 * What can be set on a dashlet that runs a report definition: how it shows its records, and with which columns, groups and
 * totals, by the report builder's own pieces. A report stays as it is: the first change makes a copy that is the dashlet's own.
 */
export function DefinitionFields({ widget, module, definition, fresh, onOwn, onTyping, onChange, children }: DefinitionFieldsProps) {
    const { view } = widget;
    const showsNumbers = useShowRecordNumber();
    /** Related modules whose fields were asked for. */
    const [opened, setOpened] = useState<string[]>([]);
    const [made, setMade] = useState<Setups>({});
    /** What a list had a row for, while a chart or a number is looked at. */
    const [listed, setListed] = useState<ReportKind>(view === 'list' ? definition.kind : 'table');

    const used = useMemo(() => new Set([...pathsShown(definition), ...conditionPaths(definition.conditions)]), [definition]);
    const paths = useMemo(() => [...new Set([...used, ...opened])].sort(), [used, opened]);
    const catalog = useReportCatalog(module, paths);
    const settled = !catalog.isLoading && !catalog.isPlaceholderData;
    const { data } = catalog;
    const { childTotals } = definition;
    const offered = useMemo(() => data && catalogWithTotals(data, childTotals), [data, childTotals]);
    const totals = useMemo(() => (data ? resolveTotals(data, childTotals).map(({ key, label }): ConditionBuilderField => ({ key, label, kind: 'number', group: CHILD_TOTALS_GROUP })) : []), [data, childTotals]);

    const start = useCallback((from: ReportCatalog) => ({ table: onForm(startTable(module, showsNumbers), from), summary: onForm(startSummary(module), from) }), [module, showsNumbers]);
    // The fields are known now: those that aren't on the form leave a start.
    useEffect(() => {
        const fits = fresh && data ? onForm(definition, data) : definition;
        if (fits !== definition) onOwn(fits, view);
    }, [fresh, data, definition, onOwn, view]);

    if (!data || !offered) {
        return (
            <>
                <Section title="Content">
                    {catalog.isError ? <FailNote onRetry={() => void catalog.refetch()}>Couldn’t read the fields.</FailNote> : [64, 40, 40, 40].map((height, i) => <Ghost key={i} sx={{ height }} />)}
                </Section>
                <Section title="Records">{children}</Section>
            </>
        );
    }
    const own = (next: ReportDefinition) => onOwn(next, view);
    const setup = drawnBy(view, definition) ?? setupFor(view, 'summary', definition, made, start(data));
    /** Another way to show the same records; the present setup is kept for as long as the editor is open. */
    const setUp = (nextView: WidgetView, kind: ReportKind) => {
        setMade({ ...made, [definition.kind]: definition });
        if (nextView === 'list') setListed(kind);
        onOwn(setupFor(nextView, kind, definition, made, start(data)), nextView);
    };
    const showAs = (next: WidgetView) => {
        // A report is shown as it is, as long as it says what the other view needs.
        if (isReportSource(widget.source) && drawnBy(next, definition)) onChange({ view: next });
        else setUp(next, next === 'list' ? listed : 'summary');
    };
    return (
        <>
            <Section title="Content">
                <Pictures<WidgetView>
                    label="As"
                    value={view}
                    onChange={showAs}
                    items={[
                        { value: 'list', label: 'List', picture: <WidgetShape shape="table" /> },
                        { value: 'chart', label: 'Chart', picture: <WidgetShape shape={chartShape(definition)} /> },
                        { value: 'number', label: 'Number', picture: <WidgetShape shape="number" /> },
                    ]}
                />
                {view === 'list' && (
                    <Field label="One Row Per">
                        <Segmented<ReportKind> label="One row per" items={ROWS_OF} value={setup.kind} onChange={(kind) => kind !== setup.kind && setUp(view, kind)} sx={{ display: 'flex', minHeight: 37, '& > button': { flex: '1 1 0', justifyContent: 'center' } }} />
                    </Field>
                )}
                {view === 'number' && setup.kind === 'summary' && <TotalField catalog={offered} definition={setup} onChange={own} />}
                {view !== 'number' && (
                    <Box sx={piecesSx}>
                        {setup.kind === 'table' ? <TableSetup catalog={offered} definition={setup} hints={false} onChange={own} /> : <SummarySetup catalog={offered} definition={setup} hints={false} onChange={own} />}
                        {view === 'chart' && <ChartSetup catalog={offered} definition={setup} forms={chartFormsOf(setup, offered)} onChange={own} />}
                    </Box>
                )}
                {view === 'list' && <RowsField value={widget.rows} onTyping={onTyping} onChange={(next) => onChange({ rows: next })} />}
                {view !== 'number' && (
                    <Fold label="Fields of related modules">
                        <RelatedFields
                            module={module}
                            catalog={data}
                            loading={catalog.isFetching}
                            definition={setup}
                            used={used}
                            onOpen={(path) => setOpened((before) => (before.includes(path) ? before : [...before, path]))}
                            onChange={own}
                        />
                    </Fold>
                )}
            </Section>
            <Section title="Records">
                <Field label="Conditions">
                    <ConditionsField module={module} conditions={definition.conditions} related={data.related} totals={totals} settled={settled} onChange={(conditions) => own({ ...definition, conditions })} />
                </Field>
                {children}
            </Section>
        </>
    );
}

/** What its chart looks like, or would. */
const chartShape = (definition: ReportDefinition) => {
    const shape = shapeOf(definition);
    return shape && shape !== 'number' ? shape : 'bars';
};

/** Every module's links are read once they are wanted. */
function RelatedFields(props: Omit<Parameters<typeof ReportModuleTree>[0], 'graph'>) {
    const links = useReportLinks();
    if (links.data) return <ReportModuleTree {...props} graph={links.data} />;
    return links.isError ? <FailNote onRetry={() => void links.refetch()}>Couldn’t read the related modules.</FailNote> : <Ghost sx={{ height: 120 }} />;
}

/** What one number says about all the records: how many there are, or a total of one of their fields. */
function TotalField({ catalog: { measures }, definition, onChange }: { catalog: ReportCatalog; definition: SummaryDefinition; onChange: (definition: SummaryDefinition) => void }) {
    const [total] = definition.measures;
    const first = measures.find(({ money }) => money) ?? measures[0];
    const pick = (fn: MeasureFn | '') => onChange({ ...definition, measures: fn && first ? [{ fn, fieldKey: total?.fieldKey ?? first.key }] : [] });
    return (
        <Field label="Total">
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' }}>
                <TextField select size="small" fullWidth value={total?.fn ?? ''} onChange={(event) => pick(event.target.value as MeasureFn | '')} sx={inputSx} slotProps={{ select: { displayEmpty: true }, htmlInput: { 'aria-label': 'What the number is' } }}>
                    <MenuItem value="">Number of records</MenuItem>
                    {first &&
                        MEASURE_FNS.map(({ value, label }) => (
                            <MenuItem key={value} value={value}>
                                {label} of
                            </MenuItem>
                        ))}
                </TextField>
                {total && <FieldPicker label="The field it totals" options={measures} value={total.fieldKey} onChange={(key) => key && onChange({ ...definition, measures: [{ ...total, fieldKey: key }] })} />}
            </Box>
        </Field>
    );
}
