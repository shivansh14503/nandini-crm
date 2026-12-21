'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { moduleFilterFields, optionLabel, useResolveOptionLabels, useTableFilterFields, type FilterCondition, type FilterFieldDef } from '@/components/common/TableFilter';
import { ConditionBuilder, conditionIssues, type ConditionBuilderField } from '@/components/settings/conditions/ConditionBuilder';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useMassFilterColumns } from '@/components/settings/mass-update/useMassFilterColumns';
import { describeRule, isConditionGroup, MAX_RULES, validateConditions, type ConditionGroup, type ConditionNode, type ConditionRule } from '@/lib/conditions/conditions';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { reportModuleLabel, MAX_REPORT_CONDITION_DEPTH, relatedKey, type ReportConditions, type ReportModule, type ReportRelatedLink } from '@/types/report.types';
import { hintSx } from './reportUi';

/**
 * A report's condition groups (RPT-05, Jira CRM-398): which records it reads. The fields are the module's Filter
 * dialog fields (form fields, the list's other columns, the record fields), tested with the condition engine's
 * operators and grouped with AND / OR up to three levels. The server compiles the tree to SQL.
 *
 * The fields of the records the module links to (RPT-06, Jira CRM-399) follow the module's own, one group per link:
 * the linked module's form and record fields, keyed `rel.<link>.<key>` and read "Organization › Billing City". The
 * report's totals of child records (RPT-08, Jira CRM-401) come last, as number fields.
 */

const EMPTY: ConditionGroup = { match: 'all', conditions: [] };

const asBuilderField = (f: FilterFieldDef, group?: string): ConditionBuilderField => ({
    key: f.key,
    label: f.label,
    kind: f.kind,
    ...(f.digitsOnly ? { digitsOnly: true } : {}),
    ...(f.unit ? { unit: f.unit } : {}),
    ...(f.options ? { options: f.options } : {}),
    ...(f.searchOptions ? { searchOptions: f.searchOptions } : {}),
    ...(group ? { group } : {}),
    labelOf: (value) => optionLabel(f, value),
});

const NO_LINKS: readonly ReportRelatedLink[] = [];
const NO_FIELDS: readonly ConditionBuilderField[] = [];

/** Every condition of a tree, groups flattened. */
const rulesOf = (group: ConditionGroup): ConditionRule[] => group.conditions.flatMap((node) => (isConditionGroup(node) ? rulesOf(node) : [node]));

/**
 * The fields a module's report can test, as the condition builder takes them: the Filter dialog's fields, then the
 * fields of each linked record (`related`, from the report catalog) under the link's name, then `extra` (the report's
 * totals of child records, each with its own group).
 */
export function useReportConditionFields(
    module: ReportModule,
    conditions: ReportConditions,
    related: readonly ReportRelatedLink[] = NO_LINKS,
    extra: readonly ConditionBuilderField[] = NO_FIELDS,
): ConditionBuilderField[] {
    const columns = useMassFilterColumns(module);
    const own = useTableFilterFields(module, columns);
    const configs = useFormConfigs();
    const { users } = useMasterData();
    // A linked record's fields are its module's form and record fields (not its list's extra columns).
    const linked = useMemo(
        () =>
            related.map((link) => ({
                link,
                fields: moduleFilterFields(configs, users, link.module).fields.map((f): FilterFieldDef => ({ ...f, key: relatedKey(link.key, f.key), label: `${link.label} › ${f.label}` })),
            })),
        [related, configs, users],
    );
    const byKey = useMemo(() => new Map([...own.byKey, ...linked.flatMap((l) => l.fields.map((f): [string, FilterFieldDef] => [f.key, f]))]), [own.byKey, linked]);
    // Names of chosen values the server looks up (a product picked by id), so the summary and the pickers read by name.
    const picked = useMemo(
        () => (conditions ? rulesOf(conditions) : []).filter((r) => r.values?.length).map((r): Record<string, FilterCondition> => ({ [r.field]: { op: 'in', values: r.values } })),
        [conditions],
    );
    useResolveOptionLabels(byKey, picked);
    return useMemo(() => {
        if (linked.length === 0 && extra.length === 0) return own.fields.map((f) => asBuilderField(f));
        return [
            ...own.fields.map((f) => asBuilderField(f, reportModuleLabel(module))),
            ...linked.flatMap((l) => l.fields.map((f) => asBuilderField(f, `${l.link.label} (${l.link.many ? 'related records' : 'linked record'})`))),
            ...extra,
        ];
    }, [own.fields, linked, extra, module]);
}

/**
 * The fields a total of child records can narrow its records by (RPT-08): the child module's own form and record
 * fields, as the server tests them. Empty without a module.
 */
export function useChildConditionFields(module: ReportModule | null, conditions: ReportConditions): ConditionBuilderField[] {
    const configs = useFormConfigs();
    const { users } = useMasterData();
    const own = useMemo(() => (module ? moduleFilterFields(configs, users, module) : null), [configs, users, module]);
    const byKey = useMemo(() => own?.byKey ?? new Map<string, FilterFieldDef>(), [own]);
    const picked = useMemo(
        () => (conditions ? rulesOf(conditions) : []).filter((r) => r.values?.length).map((r): Record<string, FilterCondition> => ({ [r.field]: { op: 'in', values: r.values } })),
        [conditions],
    );
    useResolveOptionLabels(byKey, picked);
    return useMemo(() => (own?.fields ?? []).map((f) => asBuilderField(f)), [own]);
}

/** The tree as it is run and saved: values trimmed, empty groups dropped (an empty group would hold for every record). */
export function tidyConditions(group: ConditionGroup): ConditionGroup {
    const conditions = group.conditions.flatMap((node): ConditionNode[] => {
        if (isConditionGroup(node)) {
            const inner = tidyConditions(node);
            return inner.conditions.length > 0 ? [inner] : [];
        }
        return [
            {
                field: node.field,
                op: node.op,
                ...(node.values ? { values: node.values } : {}),
                ...(node.value !== undefined ? { value: node.value.trim() } : {}),
                ...(node.value2 !== undefined ? { value2: node.value2.trim() } : {}),
            },
        ];
    });
    return { match: group.match, conditions };
}

/** The tree in words, one line per condition, groups indented under "All of these" / "Any of these". */
export function ConditionSummary({ group, fields }: { group: ConditionGroup; fields: readonly ConditionBuilderField[] }) {
    // A chosen value the options don't list (an inactive user, a product found by search) still reads by name.
    const named = useMemo(() => {
        const chosen = new Map<string, Set<string>>();
        for (const rule of rulesOf(group)) for (const v of rule.values ?? []) chosen.set(rule.field, (chosen.get(rule.field) ?? new Set()).add(v));
        return fields.map((f) => {
            const extra = [...(chosen.get(f.key) ?? [])].filter((v) => !f.options?.some((o) => o.value.toLowerCase() === v.toLowerCase()));
            return extra.length ? { ...f, options: [...(f.options ?? []), ...extra.map((value) => ({ value, label: f.labelOf?.(value) ?? value }))] } : f;
        });
    }, [group, fields]);
    return <SummaryLines group={group} fields={named} />;
}

function SummaryLines({ group, fields }: { group: ConditionGroup; fields: readonly ConditionBuilderField[] }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>{group.match === 'any' ? 'Any of these (OR)' : 'All of these (AND)'}</Typography>
            <Box component="ul" sx={{ m: 0, mt: 0.25, pl: 2.25, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                {group.conditions.map((node, i) => (
                    <Box component="li" key={i} sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-primary)', overflowWrap: 'anywhere' }}>
                        {isConditionGroup(node) ? <SummaryLines group={node} fields={fields} /> : describeRule(node, fields)}
                    </Box>
                ))}
            </Box>
        </Box>
    );
}

/** The editor of a report's condition groups. Apply keeps the tree only when every condition is complete. */
export function ReportConditionsDialog({
    value,
    fields,
    recordsLabel,
    onApply,
    onClose,
}: {
    value: ReportConditions;
    fields: readonly ConditionBuilderField[];
    /** "opportunities", for the hints. */
    recordsLabel: string;
    onApply: (next: ReportConditions) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<ConditionGroup>(value ?? EMPTY);
    const [touched, setTouched] = useState(false);
    const tidy = useMemo(() => tidyConditions(draft), [draft]);
    const problems = useMemo(() => validateConditions(draft, fields), [draft, fields]);
    const issues = useMemo(() => conditionIssues(problems), [problems]);

    const apply = () => {
        if (problems.length > 0) {
            setTouched(true);
            return;
        }
        onApply(tidy.conditions.length > 0 ? tidy : null);
    };

    return (
        <Dialog open onClose={onClose} maxWidth="md" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Conditions</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '4px !important' }}>
                <Typography sx={hintSx}>
                    The report reads the {recordsLabel} these conditions keep. Use a group to mix AND with OR, for example two conditions that must both hold, or else two others. Groups can sit inside
                    groups, up to {MAX_REPORT_CONDITION_DEPTH} levels, with {MAX_RULES} conditions in all.
                </Typography>
                {touched && problems.length > 0 && (
                    <Alert severity="error">{problems.length === 1 ? 'One condition is not complete.' : `${problems.length} conditions are not complete.`} Finish or remove what is marked below.</Alert>
                )}
                <ConditionBuilder
                    value={draft}
                    onChange={setDraft}
                    fields={fields}
                    issues={touched ? issues : {}}
                    maxDepth={MAX_REPORT_CONDITION_DEPTH}
                    emptyText="No conditions: the report reads every record your role can view."
                />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={() => setDraft(EMPTY)} disabled={draft.conditions.length === 0} variant="outlined" sx={{ ...secondaryButtonSx, mr: 'auto' }}>
                    Clear all
                </Button>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={apply} variant="contained" sx={primaryButtonSx}>
                    Apply
                </Button>
            </DialogActions>
        </Dialog>
    );
}
