'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { ConditionBuilder, conditionIssues, countConditions } from '@/components/settings/conditions/ConditionBuilder';
import { inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { validateConditions, type ConditionGroup } from '@/lib/conditions/conditions';
import {
    CHILD_FNS,
    MAX_CHILD_TOTAL_LABEL,
    MAX_CHILD_TOTALS,
    MAX_REPORT_CONDITION_DEPTH,
    type ChildFn,
    type ChildTotal,
    type ReportCatalog,
    type ReportChildModule,
} from '@/types/report.types';
import { tidyConditions, useChildConditionFields } from './ReportConditions';
import { FieldPicker } from './ReportSetupPanel';
import { childModuleOf, defaultTotalLabel, newTotalId, resolveTotals } from './reportTotalRules';
import { fieldLabelSx, hintSx } from './reportUi';

/**
 * A report's totals of child records (RPT-08, Jira CRM-401): for each record of the report's module, how many records
 * of another module link to it, or a total of a number field of theirs (each organization's open opportunities and
 * their value). The card lists them; the dialog picks the child module, what to work out, and which child records
 * count. A total is then a column, a sort key, a summary's total and a number field in Conditions.
 */

const EMPTY: ConditionGroup = { match: 'all', conditions: [] };

const iconButtonSx = {
    color: 'var(--mui-palette-text-secondary)',
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

const removeButtonSx = {
    color: 'var(--mui-palette-text-muted)',
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
} as const;

const rowSx = {
    display: 'flex',
    alignItems: 'center',
    gap: 0.5,
    minWidth: 0,
    minHeight: 44,
    pl: 1.25,
    pr: 0.5,
    py: 0.5,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
} as const;

/** The report's totals, each with Edit and Remove, and the button that adds one. */
export function TotalsSetup({
    catalog,
    totals,
    recordsLabel,
    onAdd,
    onEdit,
    onRemove,
}: {
    catalog: ReportCatalog;
    totals: ChildTotal[];
    /** "organizations", for the hints. */
    recordsLabel: string;
    onAdd: () => void;
    onEdit: (total: ChildTotal) => void;
    onRemove: (total: ChildTotal) => void;
}) {
    const resolved = useMemo(() => new Map(resolveTotals(catalog, totals).map((t) => [t.total.id, t])), [catalog, totals]);
    if (catalog.children.length === 0 && totals.length === 0) {
        return <Typography sx={hintSx}>No other module&apos;s records link to {recordsLabel} (or your role can&apos;t view them), so there is nothing to count here.</Typography>;
    }
    const full = totals.length >= MAX_CHILD_TOTALS;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
            {totals.map((total) => {
                const known = resolved.get(total.id);
                const narrowed = total.conditions ? countConditions(total.conditions) : 0;
                const name = known?.label ?? total.label ?? 'Total';
                return (
                    <Box key={total.id} sx={rowSx}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.8rem', color: known ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-muted)', overflowWrap: 'anywhere' }}>{name}</Typography>
                            <Typography sx={{ ...hintSx, fontSize: '0.7rem' }}>
                                {known
                                    ? `${known.child.label}${narrowed ? ` · ${narrowed === 1 ? '1 condition' : `${narrowed} conditions`}` : ' · all records'}`
                                    : 'Can no longer be worked out: its link or number field left the form, or your role can’t view those records.'}
                            </Typography>
                        </Box>
                        <Tooltip title="Edit total">
                            <IconButton size="small" aria-label={`Edit ${name}`} onClick={() => onEdit(total)} sx={iconButtonSx}>
                                <EditOutlinedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                        <Tooltip title="Remove total">
                            <IconButton size="small" aria-label={`Remove ${name}`} onClick={() => onRemove(total)} sx={removeButtonSx}>
                                <CloseRoundedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                    </Box>
                );
            })}
            {!full && catalog.children.length > 0 && (
                <Box>
                    <Button size="small" variant="outlined" startIcon={<AddRoundedIcon />} onClick={onAdd} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                        Add a related total
                    </Button>
                </Box>
            )}
            <Typography sx={hintSx}>
                {full
                    ? `A report can have at most ${MAX_CHILD_TOTALS} related totals.`
                    : totals.length
                      ? 'Use a total as a column, to sort by, as a summary total, or in Conditions (for example: is exactly 0).'
                      : `Count or add up the records linked to each of the ${recordsLabel}: for example each one's open opportunities, or its activities in the last 30 days.`}
            </Typography>
        </Box>
    );
}

/** A new total of the first child module: a count of all its records. */
export function newTotal(catalog: Pick<ReportCatalog, 'children'>, totals: readonly ChildTotal[]): ChildTotal | null {
    const child = catalog.children[0];
    return child ? { id: newTotalId(totals), module: child.module, link: child.link, fn: 'count', fieldKey: null, conditions: null, label: null } : null;
}

const childValue = (child: Pick<ReportChildModule, 'module' | 'link'>) => `${child.module}/${child.link}`;

/** The editor of one total. Apply keeps it only when it is complete (a field to total, every condition finished). */
export function ReportTotalDialog({
    catalog,
    value,
    recordsLabel,
    onApply,
    onClose,
}: {
    catalog: ReportCatalog;
    value: ChildTotal;
    /** "organizations", for the hints. */
    recordsLabel: string;
    onApply: (next: ChildTotal) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<ChildTotal>(value);
    const [touched, setTouched] = useState(false);
    const child = childModuleOf(catalog, draft);
    const tree = draft.conditions ?? EMPTY;
    const fields = useChildConditionFields(child?.module ?? null, draft.conditions);
    const problems = useMemo(() => validateConditions(tree, fields), [tree, fields]);
    const issues = useMemo(() => conditionIssues(problems), [problems]);
    const measure = draft.fn === 'count' ? undefined : child?.measures.find((m) => m.key === draft.fieldKey);
    const needsField = draft.fn !== 'count' && !measure;

    const setChild = (next: ReportChildModule) => {
        // Another module has other fields: its total starts again as a count of all its records.
        if (next.module !== draft.module) setDraft({ ...draft, module: next.module, link: next.link, fn: 'count', fieldKey: null, conditions: null });
        else setDraft({ ...draft, link: next.link });
    };
    const setFn = (fn: ChildFn) => setDraft({ ...draft, fn, fieldKey: fn === 'count' ? null : (draft.fieldKey ?? child?.measures[0]?.key ?? null) });
    const apply = () => {
        if (!child || needsField || problems.length > 0) {
            setTouched(true);
            return;
        }
        const tidy = tidyConditions(tree);
        onApply({ ...draft, label: draft.label?.trim() || null, conditions: tidy.conditions.length > 0 ? tidy : null });
    };

    return (
        <Dialog open onClose={onClose} maxWidth="md" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Related total</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
                <Typography sx={hintSx}>
                    One figure for each of the {recordsLabel}, worked out from the records linked to it. Only records your role can view are counted, so two people may see different figures.
                </Typography>
                {!child && <Alert severity="warning">The records this total counted are no longer linked to {recordsLabel}, or your role can&apos;t view them. Pick other records.</Alert>}
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2 }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={fieldLabelSx}>Linked Records</Typography>
                        <TextField
                            select
                            fullWidth
                            size="small"
                            value={child ? childValue(child) : ''}
                            onChange={(e) => {
                                const next = catalog.children.find((c) => childValue(c) === e.target.value);
                                if (next) setChild(next);
                            }}
                            error={touched && !child}
                            sx={inputSx}
                            slotProps={{ htmlInput: { 'aria-label': 'Linked records' } }}
                        >
                            {catalog.children.map((c) => (
                                <MenuItem key={childValue(c)} value={childValue(c)}>
                                    {c.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={fieldLabelSx}>Work Out</Typography>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', minWidth: 0, flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
                            <TextField
                                select
                                size="small"
                                value={draft.fn}
                                onChange={(e) => setFn(e.target.value as ChildFn)}
                                sx={{ ...inputSx, flex: draft.fn === 'count' ? '1 1 180px' : '0 0 132px', minWidth: 0 }}
                                slotProps={{ htmlInput: { 'aria-label': 'Work out' } }}
                            >
                                {CHILD_FNS.map((f) => (
                                    <MenuItem key={f.value} value={f.value} disabled={f.value !== 'count' && !child?.measures.length}>
                                        {f.label}
                                    </MenuItem>
                                ))}
                            </TextField>
                            {draft.fn !== 'count' && (
                                <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
                                    <FieldPicker label="Field to total" placeholder="Pick a number field…" options={child?.measures ?? []} value={measure?.key ?? null} onChange={(key) => setDraft({ ...draft, fieldKey: key })} />
                                </Box>
                            )}
                        </Box>
                        {touched && needsField && <Typography sx={{ ...hintSx, mt: 0.5, color: 'var(--mui-palette-error-main)' }}>Pick the number field to total.</Typography>}
                        {child && child.measures.length === 0 && <Typography sx={{ ...hintSx, mt: 0.5 }}>{child.label} have no number fields, so they can only be counted.</Typography>}
                    </Box>
                </Box>
                <Box>
                    <Typography sx={fieldLabelSx}>Label</Typography>
                    <TextField
                        fullWidth
                        size="small"
                        value={draft.label ?? ''}
                        onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                        placeholder={child ? defaultTotalLabel(draft.fn, child, measure) : undefined}
                        sx={inputSx}
                        slotProps={{ htmlInput: { maxLength: MAX_CHILD_TOTAL_LABEL, 'aria-label': 'Label' } }}
                    />
                    <Typography sx={{ ...hintSx, mt: 0.5 }}>How the total is named as a column and in Conditions, for example &quot;Open opportunities&quot;. Leave empty for the name shown.</Typography>
                </Box>
                {child && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                        <Typography sx={{ ...fieldLabelSx, mb: 0 }}>Only Count Records Where</Typography>
                        {touched && problems.length > 0 && (
                            <Alert severity="error">{problems.length === 1 ? 'One condition is not complete.' : `${problems.length} conditions are not complete.`} Finish or remove what is marked below.</Alert>
                        )}
                        <ConditionBuilder
                            value={tree}
                            onChange={(conditions) => setDraft({ ...draft, conditions })}
                            fields={fields}
                            issues={touched ? issues : {}}
                            maxDepth={MAX_REPORT_CONDITION_DEPTH}
                            emptyText="No conditions: every linked record your role can view is counted."
                        />
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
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
