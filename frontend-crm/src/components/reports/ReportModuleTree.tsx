'use client';

import React, { useMemo, useState } from 'react';
import { Box, ButtonBase, CircularProgress, IconButton, InputAdornment, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import FunctionsRoundedIcon from '@mui/icons-material/FunctionsRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import WorkspacesOutlinedIcon from '@mui/icons-material/WorkspacesOutlined';
import { Badge, inputSx } from '@/components/settings/form-customization/builderUi';
import { getModuleColor } from '@/theme/moduleColors';
import {
    reportModuleColorKey,
    reportModuleLabel,
    MAX_PATH_LINKS,
    MAX_REPORT_COLUMNS,
    MAX_REPORT_GROUPS,
    MAX_REPORT_MEASURES,
    pathAndAncestors,
    type ReportCatalog,
    type ReportDefinition,
    type ReportFieldOption,
    type ReportLinkGraph,
    type ReportModule,
} from '@/types/report.types';
import { childNodes, type PathNode } from './reportPaths';
import { DATE_TYPES, fieldLabelSx, hintSx } from './reportUi';

/**
 * The report builder's module tree (Jira CRM-406): the report's module, under it every module its records link to and
 * every module whose records link to it, and the same again under each of those. Picking a module lists its fields
 * below; a click puts a field in the report (a table's column; a summary's grouping or total). The fields of every
 * module opened here are also offered by the other pickers of the builder (Add a column, Sort, Chart, Conditions).
 */

const rowSx = {
    display: 'flex',
    alignItems: 'center',
    gap: 0.5,
    minWidth: 0,
    minHeight: 34,
    borderRadius: '6px',
    textAlign: 'left',
    justifyContent: 'flex-start',
    width: '100%',
    '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' },
    '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
} as const;

const paneSx = {
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '8px',
    backgroundColor: 'var(--mui-palette-background-paper)',
    overflowY: 'auto',
    p: 0.5,
} as const;

const actionSx = {
    color: 'var(--mui-palette-text-secondary)',
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

/** One module of the tree, with the modules under it while it is open. */
function TreeNode({
    node,
    graph,
    open,
    selected,
    used,
    onToggle,
    onSelect,
}: {
    node: PathNode;
    graph: ReportLinkGraph;
    open: ReadonlySet<string>;
    selected: string | null;
    /** Paths the report already names. */
    used: ReadonlySet<string>;
    onToggle: (id: string) => void;
    onSelect: (node: PathNode) => void;
}) {
    const id = node.path ?? '';
    const children = useMemo(() => childNodes(graph, node), [graph, node]);
    const isOpen = open.has(id);
    const isSelected = selected === node.path;
    const color = getModuleColor(reportModuleColorKey(node.module));
    return (
        <Box role="treeitem" aria-expanded={children.length ? isOpen : undefined} aria-selected={isSelected}>
            <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0, pl: `${node.depth * 16}px` }}>
                {children.length > 0 ? (
                    <IconButton size="small" aria-label={`${isOpen ? 'Hide' : 'Show'} the modules related to ${node.label}`} onClick={() => onToggle(id)} sx={{ ...actionSx, width: 32, height: 32 }}>
                        {isOpen ? <ExpandMoreRoundedIcon sx={{ fontSize: 18 }} /> : <ChevronRightRoundedIcon sx={{ fontSize: 18 }} />}
                    </IconButton>
                ) : (
                    <Box sx={{ width: 32, flex: '0 0 32px' }} />
                )}
                <ButtonBase
                    onClick={() => onSelect(node)}
                    sx={{
                        ...rowSx,
                        px: 0.75,
                        ...(isSelected ? { backgroundColor: 'var(--mui-palette-primary-soft)', '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)' } } : {}),
                    }}
                >
                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', flex: '0 0 8px', backgroundColor: color.main }} />
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: isSelected || node.path === null ? 700 : 500, color: isSelected ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-900)', overflowWrap: 'anywhere', minWidth: 0 }}>
                        {node.label}
                    </Typography>
                    {node.many && (
                        <Badge tone="neutral" title="Many records: a report that shows their fields lists one line for each.">
                            Many
                        </Badge>
                    )}
                    {node.path !== null && used.has(node.path) && <CheckRoundedIcon aria-label="In the report" sx={{ fontSize: 15, color: 'var(--crm-text-blue-600)', ml: 'auto', flex: '0 0 auto' }} />}
                </ButtonBase>
            </Box>
            {isOpen && children.length > 0 && (
                <Box role="group">
                    {children.map((child) => (
                        <TreeNode key={child.path} node={child} graph={graph} open={open} selected={selected} used={used} onToggle={onToggle} onSelect={onSelect} />
                    ))}
                </Box>
            )}
        </Box>
    );
}

/** A field of the picked module, as the list shows it. */
interface FieldRow {
    key: string;
    label: string;
    group: string;
    /** Table reports: its column. */
    column?: ReportFieldOption;
    /** Summaries: it can be grouped by / totalled. */
    groupBy?: ReportFieldOption;
    measure?: ReportFieldOption;
}

/** The part of a related field's label after its path ("Organization › Billing City" → "Billing City"). */
const ownLabel = (text: string, prefix: string) => (prefix && text.startsWith(`${prefix} › `) ? text.slice(prefix.length + 3) : text);

export function ReportModuleTree({
    module,
    graph,
    catalog,
    loading,
    definition,
    used,
    onOpen,
    onChange,
}: {
    module: ReportModule;
    graph: ReportLinkGraph;
    catalog: ReportCatalog;
    /** The picked module's fields are on their way. */
    loading: boolean;
    definition: ReportDefinition;
    /** Paths the report names (columns, groupings, totals, sort, conditions). */
    used: ReadonlySet<string>;
    /** A module was picked: its fields are wanted in the catalog. */
    onOpen: (path: string) => void;
    onChange: (definition: ReportDefinition) => void;
}) {
    const root = useMemo((): PathNode => ({ path: null, label: reportModuleLabel(module), module, many: false, depth: 0 }), [module]);
    // The report's module starts open, and so does every module the report already names.
    const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(['', ...[...used].flatMap((path) => pathAndAncestors(path).slice(0, -1))]));
    const [selected, setSelected] = useState<PathNode>(root);
    const [search, setSearch] = useState('');

    const toggle = (id: string) =>
        setOpen((before) => {
            const next = new Set(before);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const select = (node: PathNode) => {
        setSelected(node);
        setSearch('');
        if (node.path !== null) onOpen(node.path);
    };

    const prefix = selected.path === null ? '' : (catalog.related.find((l) => l.key === selected.path)?.label ?? '');
    const rows = useMemo((): FieldRow[] => {
        const mine = (o: ReportFieldOption) => (o.link ?? null) === selected.path && !o.key.startsWith('child.');
        const base = (o: ReportFieldOption) => ({ key: o.key, label: ownLabel(o.label, prefix), group: ownLabel(o.group, prefix) });
        if (definition.kind === 'table') return catalog.columns.filter(mine).map((o) => ({ ...base(o), column: o }));
        const byKey = new Map<string, FieldRow>();
        for (const o of catalog.groupBy.filter(mine)) byKey.set(o.key, { ...base(o), groupBy: o });
        for (const o of catalog.measures.filter(mine)) byKey.set(o.key, { ...(byKey.get(o.key) ?? base(o)), measure: o });
        return [...byKey.values()];
    }, [catalog, definition.kind, selected.path, prefix]);
    const term = search.trim().toLowerCase();
    const shown = term ? rows.filter((r) => r.label.toLowerCase().includes(term) || r.group.toLowerCase().includes(term)) : rows;
    const waiting = loading && selected.path !== null && !catalog.related.some((l) => l.key === selected.path);
    // The picked module, or one on the way to it, holds many records for each record above it.
    const multiplies = selected.path !== null && pathAndAncestors(selected.path).some((path) => catalog.related.find((l) => l.key === path)?.many);

    const fieldAction = (row: FieldRow) => {
        if (definition.kind === 'table') {
            const has = definition.columns.includes(row.key);
            const full = !has && definition.columns.length >= MAX_REPORT_COLUMNS;
            const last = has && definition.columns.length < 2;
            return (
                <Tooltip title={has ? (last ? 'A report needs at least one column' : 'Remove from the columns') : full ? `A report can show at most ${MAX_REPORT_COLUMNS} columns` : 'Add as a column'}>
                    <span>
                        <IconButton
                            size="small"
                            disabled={full || last}
                            aria-label={has ? `Remove ${row.label} from the columns` : `Add ${row.label} as a column`}
                            aria-pressed={has}
                            onClick={() => {
                                const columns = has ? definition.columns.filter((k) => k !== row.key) : [...definition.columns, row.key];
                                onChange({ ...definition, columns, sortBy: definition.sortBy && columns.includes(definition.sortBy) ? definition.sortBy : null });
                            }}
                            sx={{ ...actionSx, width: 32, height: 32, ...(has ? { color: 'var(--crm-text-blue-600)' } : {}) }}
                        >
                            {has ? <CheckRoundedIcon sx={{ fontSize: 18 }} /> : <AddRoundedIcon sx={{ fontSize: 18 }} />}
                        </IconButton>
                    </span>
                </Tooltip>
            );
        }
        const grouped = definition.groups.some((g) => g.fieldKey === row.key);
        const groupsFull = definition.groups.length >= MAX_REPORT_GROUPS;
        const totalsFull = definition.measures.length >= MAX_REPORT_MEASURES;
        return (
            <Box sx={{ display: 'flex', flex: '0 0 auto' }}>
                {row.groupBy && (
                    <Tooltip title={grouped ? 'Remove from Group By' : groupsFull ? `Group by at most ${MAX_REPORT_GROUPS} fields` : 'Group by this field'}>
                        <span>
                            <IconButton
                                size="small"
                                disabled={!grouped && groupsFull}
                                aria-label={grouped ? `Stop grouping by ${row.label}` : `Group by ${row.label}`}
                                aria-pressed={grouped}
                                onClick={() => {
                                    const groups = grouped
                                        ? definition.groups.filter((g) => g.fieldKey !== row.key)
                                        : [...definition.groups, { fieldKey: row.key, ...(DATE_TYPES.has(row.groupBy?.type ?? '') ? { bucket: 'month' as const } : {}) }];
                                    onChange({ ...definition, groups });
                                }}
                                sx={{ ...actionSx, width: 32, height: 32, ...(grouped ? { color: 'var(--crm-text-blue-600)' } : {}) }}
                            >
                                {grouped ? <CheckRoundedIcon sx={{ fontSize: 18 }} /> : <WorkspacesOutlinedIcon sx={{ fontSize: 17 }} />}
                            </IconButton>
                        </span>
                    </Tooltip>
                )}
                {row.measure && (
                    <Tooltip title={totalsFull ? `A report can show at most ${MAX_REPORT_MEASURES} totals` : 'Add its sum as a total'}>
                        <span>
                            <IconButton
                                size="small"
                                disabled={totalsFull}
                                aria-label={`Total ${row.label}`}
                                onClick={() => onChange({ ...definition, measures: [...definition.measures, { fn: 'sum', fieldKey: row.key }] })}
                                sx={{ ...actionSx, width: 32, height: 32 }}
                            >
                                <FunctionsRoundedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </span>
                    </Tooltip>
                )}
            </Box>
        );
    };

    let lastGroup = '';
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box>
                <Typography sx={fieldLabelSx}>Modules</Typography>
                <Box role="tree" aria-label="Modules" sx={{ ...paneSx, maxHeight: 260 }}>
                    <TreeNode node={root} graph={graph} open={open} selected={selected.path} used={used} onToggle={toggle} onSelect={select} />
                </Box>
                <Typography sx={{ ...hintSx, mt: 0.75 }}>
                    Open a module to reach the modules related to it, up to {MAX_PATH_LINKS} steps away. Pick one to list its fields below; its fields are then also offered under Columns, Chart and
                    Conditions.
                </Typography>
            </Box>

            <Box sx={{ minWidth: 0 }}>
                <Typography sx={fieldLabelSx}>Fields of {selected.path === null ? selected.label : prefix || selected.label}</Typography>
                <TextField
                    size="small"
                    fullWidth
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search fields…"
                    sx={{ ...inputSx, mb: 0.75 }}
                    slotProps={{
                        htmlInput: { 'aria-label': 'Search fields' },
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
                <Box sx={{ ...paneSx, maxHeight: 300 }}>
                    {waiting && (
                        <Box sx={{ py: 2, display: 'flex', justifyContent: 'center' }}>
                            <CircularProgress size={18} aria-label="Loading the fields" />
                        </Box>
                    )}
                    {!waiting && shown.length === 0 && (
                        <Typography sx={{ ...hintSx, p: 1 }}>
                            {term ? 'No field matches.' : definition.kind === 'summary' ? 'This module has no field a summary can group by or total.' : 'This module has no fields to show.'}
                        </Typography>
                    )}
                    {!waiting &&
                        shown.map((row) => {
                            const heading = row.group !== lastGroup ? row.group : null;
                            lastGroup = row.group;
                            return (
                                <React.Fragment key={row.key}>
                                    {heading && (
                                        <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--mui-palette-text-muted)', px: 1, pt: 0.75, pb: 0.25 }}>
                                            {heading}
                                        </Typography>
                                    )}
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, minHeight: 34, pl: 1, borderRadius: '6px', '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' } }}>
                                        <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.8rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{row.label}</Typography>
                                        {fieldAction(row)}
                                    </Box>
                                </React.Fragment>
                            );
                        })}
                </Box>
                <Typography sx={{ ...hintSx, mt: 0.75 }}>
                    {definition.kind === 'table' ? 'Use + to add a field as a column.' : 'Group by a field, or add the sum of a number as a total.'}
                    {multiplies ? ` ${prefix} can hold many records: once one of these fields is in the report, it lists one line for each of them.` : ''}
                </Typography>
            </Box>
        </Box>
    );
}
