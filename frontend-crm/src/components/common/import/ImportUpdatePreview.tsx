'use client';

import React, { useMemo, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { ExpandLessRounded, ExpandMoreRounded } from '@mui/icons-material';
import type { ImportPreview, ImportPreviewAction, ImportPreviewRow } from '@/services/import.service';
import type { MappedRow } from './types';

/**
 * The preview step of an update import (DAT-04 PR C): what each row would do, as the server matched it (`POST
 * /api/import/:entity/preview`). Rows the wizard's own checks refuse are never sent and show as "Can't import".
 */

export interface ImportUpdatePreviewProps {
    /** Every row of the file, with the wizard's own checks. */
    rows: MappedRow[];
    preview: ImportPreview;
    plural: string;
    previewLimit?: number;
}

type Filter = 'all' | 'new' | 'updates' | 'skipped' | 'problems';

const FILTER_ACTIONS: Record<Filter, readonly ImportPreviewAction[]> = {
    all: ['create', 'update', 'unchanged', 'skip', 'fail'],
    new: ['create'],
    updates: ['update', 'unchanged'],
    skipped: ['skip'],
    problems: ['fail'],
};

const FILTER_LABELS: Record<Filter, string> = { all: 'All', new: 'New', updates: 'Updates', skipped: 'Skipped', problems: 'Problems' };

interface Tone {
    bg: string;
    color: string;
    border: string;
}

const TONES: Record<ImportPreviewAction, Tone> = {
    create: { bg: 'var(--crm-emerald-50)', color: 'var(--crm-emerald-600)', border: 'var(--crm-emerald-200)' },
    update: { bg: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', border: 'var(--mui-palette-primary-softBorder)' },
    unchanged: { bg: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', border: 'var(--mui-palette-border-main)' },
    skip: { bg: 'var(--mui-palette-warning-soft)', color: 'var(--mui-palette-warning-main)', border: 'var(--mui-palette-warning-softBorder)' },
    fail: { bg: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', border: 'var(--mui-palette-error-softBorder)' },
};

const TILE_LABELS: Record<ImportPreviewAction, string> = { create: 'Add', update: 'Update', unchanged: 'No change', skip: 'Skip', fail: "Can't import" };

const badgeSx = (tone: Tone) => ({
    display: 'inline-flex',
    alignItems: 'center',
    px: 1,
    py: 0.3,
    borderRadius: '12px',
    fontSize: '0.72rem',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    backgroundColor: tone.bg,
    color: tone.color,
    border: `1px solid ${tone.border}`,
});

const pillSx = (active: boolean) => ({
    px: 1.2,
    py: 0.4,
    minHeight: 32,
    borderRadius: '8px',
    fontSize: '0.74rem',
    fontWeight: 600,
    border: `1px solid ${active ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)'}`,
    backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
    color: active ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-700)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
    '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
});

const headCellSx = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-subtle)', whiteSpace: 'nowrap' } as const;
const smallTextSx = { fontSize: '0.76rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' } as const;

/** "Update LD-0012", "New", "Skip: no match", "Error". */
function actionLabel(row: ImportPreviewRow): string {
    if (row.action === 'create') return 'New';
    if (row.action === 'update') return `Update ${row.match?.code ?? ''}`.trim();
    if (row.action === 'unchanged') return `No change ${row.match?.code ?? ''}`.trim();
    if (row.action === 'skip') return 'Skip: no match';
    return 'Error';
}

/** The server's rows, with the rows the wizard refused (never sent) as failures, in file order. Pure. */
export function mergedPreviewRows(rows: readonly MappedRow[], preview: ImportPreview): ImportPreviewRow[] {
    const byNumber = new Map(preview.rows.map((r) => [r.rowNumber, r]));
    return rows.map((r) =>
        r.errors.length > 0 ? { rowNumber: r.rowNumber, action: 'fail' as const, reasons: r.errors } : (byNumber.get(r.rowNumber) ?? { rowNumber: r.rowNumber, action: 'fail' as const, reasons: ['The row could not be checked.'] })
    );
}

/** Rows per action. Pure. */
export function previewCounts(rows: readonly ImportPreviewRow[]): Record<ImportPreviewAction, number> {
    const counts: Record<ImportPreviewAction, number> = { create: 0, update: 0, unchanged: 0, skip: 0, fail: 0 };
    rows.forEach((r) => counts[r.action]++);
    return counts;
}

function Changes({ row }: { row: ImportPreviewRow }) {
    const [open, setOpen] = useState(false);
    const changes = row.changes ?? [];
    if (changes.length === 0) return null;
    return (
        <Box sx={{ mt: 0.5 }}>
            <ButtonBase
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                sx={{ minHeight: 32, gap: 0.25, fontSize: '0.74rem', fontWeight: 600, color: 'var(--crm-text-blue-700)', borderRadius: '6px', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' } }}
            >
                {open ? <ExpandLessRounded fontSize="small" /> : <ExpandMoreRounded fontSize="small" />}
                {changes.length === 1 ? '1 change' : `${changes.length} changes`}
            </ButtonBase>
            {open && (
                <Box component="ul" sx={{ m: 0, pl: 2.2, display: 'flex', flexDirection: 'column', gap: 0.4 }}>
                    {changes.map((c) => (
                        <Box component="li" key={c.key} sx={smallTextSx}>
                            <Box component="span" sx={{ fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                {c.label}:
                            </Box>{' '}
                            <Box component="span" sx={{ color: 'var(--mui-palette-text-secondary)', textDecoration: c.from ? 'line-through' : 'none' }}>
                                {c.from || '(blank)'}
                            </Box>
                            {' → '}
                            <Box component="span" sx={{ fontWeight: 600 }}>{c.to || '(blank)'}</Box>
                        </Box>
                    ))}
                </Box>
            )}
        </Box>
    );
}

export function ImportUpdatePreview({ rows, preview, plural, previewLimit = 50 }: ImportUpdatePreviewProps) {
    const merged = useMemo(() => mergedPreviewRows(rows, preview), [rows, preview]);
    const counts = useMemo(() => previewCounts(merged), [merged]);
    const [filter, setFilter] = useState<Filter>('all');
    const listed = merged.filter((r) => FILTER_ACTIONS[filter].includes(r.action));
    const shown = listed.slice(0, previewLimit);
    const filters = (Object.keys(FILTER_ACTIONS) as Filter[]).filter((f) => f === 'all' || FILTER_ACTIONS[f].some((a) => counts[a] > 0));
    const updates = counts.update + counts.unchanged;
    const noun = plural.toLowerCase();

    return (
        <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(5, minmax(0, 1fr))' }, gap: 1, mb: 1.5 }}>
                {(Object.keys(TILE_LABELS) as ImportPreviewAction[]).map((action) => (
                    <Box key={action} sx={{ minWidth: 0, px: 1.25, py: 1, borderRadius: '10px', backgroundColor: TONES[action].bg, border: `1px solid ${TONES[action].border}` }}>
                        <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, color: counts[action] ? TONES[action].color : 'var(--mui-palette-text-secondary)', lineHeight: 1.2 }}>{counts[action]}</Typography>
                        <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>{TILE_LABELS[action]}</Typography>
                    </Box>
                ))}
            </Box>

            {filters.length > 2 && (
                <Box sx={{ display: 'flex', gap: 0.8, flexWrap: 'wrap', mb: 1.5 }}>
                    {filters.map((f) => (
                        <ButtonBase key={f} onClick={() => setFilter(f)} aria-pressed={filter === f} sx={pillSx(filter === f)}>
                            {FILTER_LABELS[f]}
                        </ButtonBase>
                    ))}
                </Box>
            )}

            <TableContainer sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', maxHeight: 380, overflowX: 'auto' }}>
                <Table size="small" stickyHeader>
                    <TableHead>
                        <TableRow>
                            <TableCell sx={headCellSx}>ROW</TableCell>
                            <TableCell sx={headCellSx}>ACTION</TableCell>
                            <TableCell sx={headCellSx}>DETAILS</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {shown.map((r) => (
                            <TableRow key={r.rowNumber} sx={{ verticalAlign: 'top' }}>
                                <TableCell sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', width: 56 }}>{r.rowNumber}</TableCell>
                                <TableCell sx={{ width: 150 }}>
                                    <Box component="span" sx={badgeSx(TONES[r.action])}>
                                        {actionLabel(r)}
                                    </Box>
                                </TableCell>
                                <TableCell sx={{ minWidth: 220 }}>
                                    {r.match && <Typography sx={{ ...smallTextSx, fontWeight: 600 }}>{r.match.name}</Typography>}
                                    {r.reasons?.map((reason) => (
                                        <Typography key={reason} sx={{ ...smallTextSx, color: r.action === 'fail' ? 'var(--mui-palette-error-main)' : 'var(--crm-slate-700)' }}>
                                            {reason}
                                        </Typography>
                                    ))}
                                    {r.action === 'unchanged' && <Typography sx={{ ...smallTextSx, color: 'var(--mui-palette-text-secondary)' }}>The file holds the values the record has.</Typography>}
                                    {r.action === 'create' && <Typography sx={{ ...smallTextSx, color: 'var(--mui-palette-text-secondary)' }}>{`Matches none of your ${noun}: added as new.`}</Typography>}
                                    <Changes row={r} />
                                </TableCell>
                            </TableRow>
                        ))}
                        {shown.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={3} sx={{ ...smallTextSx, textAlign: 'center', py: 3, color: 'var(--mui-palette-text-secondary)' }}>
                                    No rows here.
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </TableContainer>

            <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)', mt: 1 }}>
                {listed.length > previewLimit ? `Showing first ${previewLimit} of ${listed.length} rows. ` : ''}
                {updates > preview.changesListed ? `Changes are listed for the first ${preview.changesListed} matched rows; the rest are counted as updates. ` : ''}
                Duplicate rules are checked while importing, so a few rows may still be skipped then.
            </Typography>
        </Box>
    );
}

/** Shown while the server matches the rows. */
export function ImportPreviewChecking({ count, plural }: { count: number; plural: string }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, py: 6, px: 2, textAlign: 'center' }}>
            <CircularProgress size={22} />
            <Typography sx={{ fontSize: '0.86rem', color: 'var(--crm-slate-700)' }}>
                {`Checking ${count} ${count === 1 ? 'row' : 'rows'} against your ${plural.toLowerCase()}…`}
            </Typography>
        </Box>
    );
}
