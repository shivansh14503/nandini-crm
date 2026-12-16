'use client';

import React from 'react';
import { Box } from '@mui/material';
import { ClampedText } from '@/components/common/ClampedText';
import type { MergeModule, MergeRecordRef, RecordMergeStatus } from '@/types/recordMerge.types';
import { fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** Record merge (DAT-02 PR 3): shared labels, value display and status pills of the merge dialog, history and undo. */

const CODE_KEY: Record<MergeModule, string> = { leads: 'leadCode', contacts: 'contactCode', organizations: 'accountCode' };
const LABEL_KEY: Record<MergeModule, string> = { leads: 'name', contacts: 'name', organizations: 'organizationName' };

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** The record's number (LD-0012) from its DTO. */
export const recordCode = (module: MergeModule, dto: Record<string, unknown> | null | undefined): string => text(dto?.[CODE_KEY[module]]);

/** The record's name from its DTO. */
export const recordLabel = (module: MergeModule, dto: Record<string, unknown> | null | undefined): string => text(dto?.[LABEL_KEY[module]]) || 'Untitled';

/** How a record is named on screen: its number when the module shows numbers (Document Series), else its name. */
export function recordName(module: MergeModule, dto: Record<string, unknown> | null | undefined, showNumber: boolean): string {
    const code = recordCode(module, dto);
    return showNumber && code ? code : recordLabel(module, dto);
}

/** The same for a record named in a merge row (`{ id, code, label }`). */
export function refName(ref: MergeRecordRef | null | undefined, showNumber: boolean, fallback = 'a record'): string {
    if (!ref) return fallback;
    if (showNumber && ref.code) return ref.code;
    return ref.label || ref.code || fallback;
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** True when a stored value counts as empty. */
export function isBlankValue(value: unknown): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return false;
}

/** A stored value as text: Yes / No, lists joined, instants in the company format, objects as their values. */
export function formatMergeValue(value: unknown): string {
    if (isBlankValue(value)) return '—';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'number') return String(value);
    if (typeof value === 'string') return ISO_INSTANT.test(value) ? fmtInstant(value) || value : value;
    if (Array.isArray(value)) return value.map((v) => formatMergeValue(v)).join(', ');
    if (typeof value === 'object') {
        const parts = Object.values(value as Record<string, unknown>)
            .filter((v) => !isBlankValue(v) && typeof v !== 'object')
            .map((v) => formatMergeValue(v));
        return parts.length ? parts.join(', ') : '—';
    }
    return String(value);
}

/**
 * A value cell, wrapped. Text is clamped to 3 lines with Show more (short values look like plain text): long text
 * fields (remarks, descriptions) can be any length, and snapshots and diffs don't say which keys are long text.
 */
export function MergeValue({ value, sx }: { value: unknown; type?: string; sx?: object }) {
    const shown = formatMergeValue(value);
    const blank = shown === '—';
    const style = {
        fontSize: '0.8rem',
        color: blank ? 'var(--mui-palette-text-muted)' : 'var(--crm-slate-900)',
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-line',
        lineHeight: 1.5,
        ...sx,
    } as const;
    if (!blank) return <ClampedText sx={style}>{shown}</ClampedText>;
    return (
        <Box component="span" sx={{ display: 'block', ...style }}>
            {shown}
        </Box>
    );
}

export const MERGE_STATUS_STYLE: Record<RecordMergeStatus, { label: string; color: string; bg: string; border: string }> = {
    running: { label: 'Merging', color: 'var(--crm-text-blue-700)', bg: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)' },
    done: { label: 'Merged', color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
    failed: { label: 'Failed', color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
    undoing: { label: 'Undoing', color: 'var(--crm-text-blue-700)', bg: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)' },
    undone: { label: 'Undone', color: 'var(--crm-slate-600)', bg: 'var(--mui-palette-background-hover)', border: 'var(--mui-palette-border-main)' },
    undo_failed: { label: 'Undo failed', color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
};

/** A merge's status as a small tinted pill. */
export function MergeStatusPill({ status }: { status: RecordMergeStatus }) {
    const style = MERGE_STATUS_STYLE[status] ?? MERGE_STATUS_STYLE.failed;
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 1,
                py: 0.25,
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                color: style.color,
                backgroundColor: style.bg,
                border: `1px solid ${style.border}`,
            }}
        >
            {style.label}
        </Box>
    );
}

/** The limits of an undo (docs/system-design.md §3.12), shown in the undo dialog. */
export const MERGE_UNDO_LIMITS: string[] = [
    'Records added to the kept record after the merge (activities, logged emails, bookings) stay with it.',
    'Related records moved elsewhere or deleted since stay as they are, and are counted below.',
    'Edits made to moved records since are kept; only their link and name go back.',
    'Fields of the kept record edited since are kept unless you tick them.',
    'A follow-up the merge cancelled comes back as a new activity; the cancelled one stays as history.',
    'External calendar events are not updated, and notifications already sent are not taken back.',
    'Emails go back by address when the kept record’s email list was edited since; an address it no longer has is re-created on the restored record.',
    'An undo can’t itself be undone: merge again instead.',
];

/** Section title inside the merge dialogs. */
export const sectionTitleSx = { fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)', ...sectionTitleCaseSx } as const;
export const hintSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 } as const;

export const tableHeadCellSx = {
    fontSize: '0.68rem',
    fontWeight: 700,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
    py: 0.75,
    px: 1.25,
    whiteSpace: 'nowrap',
} as const;

export const tableCellSx = {
    fontSize: '0.8rem',
    color: 'var(--crm-slate-900)',
    borderBottom: '1px solid var(--mui-palette-border-light)',
    py: 0.9,
    px: 1.25,
    verticalAlign: 'top',
    overflowWrap: 'anywhere',
} as const;
