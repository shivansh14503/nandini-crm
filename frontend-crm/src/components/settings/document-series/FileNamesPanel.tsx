'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, ButtonBase, Chip, MenuItem, Skeleton, TextField, Tooltip, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import { AppToast } from '@/components/common/AppToast';
import { Badge, errorMessage, inputSx, panelHeaderSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useDocumentSeries } from '@/hooks/queries/useDocumentSeries';
import {
    buildFileName,
    defaultFileNameFormat,
    FILE_NAME_DOCUMENT_INFO,
    FILE_NAME_DOCUMENTS,
    FILE_NAME_STYLE_LABELS,
    FILE_NAME_STYLES,
    fileNamePatternIssues,
    type FileNameDocument,
    type FileNameFormat,
    type FileNameSettings,
    type FileNameStyle,
    type FileNameValues,
} from '@/lib/file-names/fileNames';
import { findCrmUser } from '@/services/masterData.store';
import { DOCUMENT_FILE_NAMES_SETTING_KEY } from '@/types/documentFileNames.types';
import type { DocumentSeriesConfig, SeriesModule } from '@/types/documentSeries.types';
import { businessWallClock, fmtDay, fmtInstant, useDisplayFormats } from '@/utils/formats';
import { holdUnsavedWork } from '@/utils/unsavedWork';
import { DocumentSeriesHeader } from './DocumentSeriesHeader';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** The series whose numbers a document's file carries. */
const SERIES_OF: Record<FileNameDocument, SeriesModule> = {
    QUOTATION: 'quotation',
    OPPORTUNITY: 'opportunity',
    SUB_OPPORTUNITY: 'subOpportunity',
    LEAD: 'lead',
    ORGANIZATION: 'organization',
    CONTACT: 'contact',
    TICKET: 'ticket',
    CONTRACT: 'contract',
    DEVELOPMENT_PROJECT: 'developmentProject',
};

const SAMPLE_TITLES: Partial<Record<FileNameDocument, string>> = {
    OPPORTUNITY: 'ERP Implementation',
    SUB_OPPORTUNITY: 'ERP Implementation',
    TICKET: 'Printer not printing',
    CONTRACT: 'Annual Maintenance Contract',
};

const STYLE_EXAMPLES: Record<FileNameStyle, string> = { slug: 'acme-traders-pvt-ltd', asTyped: 'Acme Traders Pvt Ltd' };

interface Sample {
    caption: string | null;
    values: FileNameValues;
}

/**
 * Sample records to preview a document's name with: the next number of its series as saved on the Numbering tab (none
 * without a series: numbers of such modules stay hidden, so the name leaves them out, as it will for real files).
 */
function samplesFor(document: FileNameDocument, config: DocumentSeriesConfig | undefined, today: string): Sample[] {
    const seriesNext = (module: SeriesModule) => config?.series.find((s) => s.module === module)?.nextCode ?? '';
    const label = FILE_NAME_DOCUMENT_INFO[document].label;
    const base: FileNameValues = {
        number: seriesNext(SERIES_OF[document]),
        customer: 'Acme Traders Pvt Ltd',
        organization: 'Acme Traders Pvt Ltd',
        contact: 'Rahul Sharma',
        title: SAMPLE_TITLES[document] ?? '',
        owner: 'Priya Mehta',
        company: 'Main Company Pvt Ltd',
        document: label,
        template: `Standard ${label}`,
        date: fmtDay(today),
        fy: config?.currentFinancialYear.label ?? '',
    };
    if (document === 'QUOTATION') {
        const number = base.number ?? '';
        const opportunityNumber = seriesNext('opportunity');
        return [
            { caption: 'New quotation', values: { ...base, baseNumber: number, revision: '', opportunityNumber } },
            { caption: 'Revised quotation (R1)', values: { ...base, number: number ? `${number}-R1` : '', baseNumber: number, revision: 'R1', opportunityNumber } },
        ];
    }
    if (document === 'SUB_OPPORTUNITY') {
        // Its own series' number, or without one its opportunity's number + -S1 (shown while opportunity numbers are).
        const opportunityNumber = seriesNext('opportunity');
        const number = base.number || (opportunityNumber ? `${opportunityNumber}-S1` : '');
        return [{ caption: null, values: { ...base, number, opportunityNumber } }];
    }
    return [{ caption: null, values: base }];
}

const sameFormat = (a: FileNameFormat, b: FileNameFormat) => a.pattern === b.pattern && a.style === b.style;

const fieldLabelSx = { fontSize: '0.75rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const monoSx = { fontFamily: 'monospace', fontSize: '0.8rem', overflowWrap: 'anywhere', wordBreak: 'break-word' } as const;

const fieldChipSx = {
    height: 32,
    borderRadius: '8px',
    fontSize: '0.76rem',
    fontWeight: 600,
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover, &:focus-visible': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

function FileNameRow({
    document,
    format,
    savedFormat,
    issues,
    open,
    samples,
    numberHidden,
    onToggle,
    onChange,
}: {
    document: FileNameDocument;
    format: FileNameFormat;
    savedFormat: FileNameFormat;
    issues: string[];
    open: boolean;
    samples: Sample[];
    /** The document's module has no series, so `{number}` is left out of its names. */
    numberHidden: boolean;
    onToggle: () => void;
    onChange: (format: FileNameFormat) => void;
}) {
    const info = FILE_NAME_DOCUMENT_INFO[document];
    const inputRef = useRef<HTMLInputElement | null>(null);
    const isDefault = sameFormat(format, defaultFileNameFormat(document));
    const unsaved = !sameFormat(format, savedFormat);
    const previews = samples.map((s) => ({ caption: s.caption, name: `${buildFileName(document, format, s.values)}.pdf` }));
    const bodyId = `file-name-${document}`;

    /** Puts `{token}` where the cursor is (over the selection), then the cursor after it. */
    const insert = (token: string) => {
        const el = inputRef.current;
        const text = `{${token}}`;
        const start = el?.selectionStart ?? format.pattern.length;
        const end = el?.selectionEnd ?? format.pattern.length;
        onChange({ ...format, pattern: format.pattern.slice(0, start) + text + format.pattern.slice(end) });
        requestAnimationFrame(() => {
            el?.focus();
            el?.setSelectionRange(start + text.length, start + text.length);
        });
    };

    return (
        <Box sx={{ borderTop: '1px solid var(--mui-palette-border-light)', '&:first-of-type': { borderTop: 'none' } }}>
            <ButtonBase
                onClick={onToggle}
                aria-expanded={open}
                aria-controls={bodyId}
                sx={{
                    width: '100%',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    px: { xs: 1.5, sm: 2 },
                    py: 1.25,
                    minHeight: 48,
                    transition: 'background-color 0.15s ease',
                    '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' },
                    '&.Mui-focusVisible': { boxShadow: 'inset 0 0 0 2px rgb(var(--crm-accent-rgb) / 0.35)' },
                }}
            >
                <Box sx={{ width: { xs: 'auto', sm: 190 }, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{info.label}</Typography>
                    {unsaved ? <Badge tone="unsaved">Unsaved</Badge> : !isDefault ? <Badge tone="custom">Custom</Badge> : null}
                </Box>
                <Typography sx={{ ...monoSx, flex: 1, minWidth: 0, color: issues.length ? 'var(--mui-palette-error-main)' : 'var(--crm-text-blue-700)' }}>
                    {issues.length ? issues[0] : previews[0]?.name}
                </Typography>
                <ExpandMoreRoundedIcon sx={{ color: 'var(--mui-palette-text-muted)', transition: 'transform 0.15s ease', transform: open ? 'rotate(180deg)' : 'none', flexShrink: 0 }} />
            </ButtonBase>

            {open && (
                <Box id={bodyId} sx={{ px: { xs: 1.5, sm: 2 }, pb: 2, pt: 0.5, display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 320px)' } }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor={`${bodyId}-pattern`} sx={{ ...fieldLabelSx, display: 'block' }}>
                            File name
                        </Typography>
                        <TextField
                            id={`${bodyId}-pattern`}
                            fullWidth
                            size="small"
                            value={format.pattern}
                            onChange={(e) => onChange({ ...format, pattern: e.target.value })}
                            error={issues.length > 0}
                            inputRef={inputRef}
                            slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' }, input: { endAdornment: <Typography sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '0.8rem' }}>.pdf</Typography> } }}
                            sx={{ ...inputSx, '& .MuiOutlinedInput-input': { fontFamily: 'monospace', fontSize: '0.85rem' } }}
                        />
                        {issues.map((issue) => (
                            <Typography key={issue} sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-error-main)', mt: 0.5 }}>
                                {issue}
                            </Typography>
                        ))}
                        <Typography sx={{ ...fieldLabelSx, mt: 1.5 }}>Insert a field</Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                            {info.fields.map((f) => (
                                <Tooltip key={f.token} title={`{${f.token}}: ${f.hint}`} describeChild>
                                    <Chip label={f.label} variant="outlined" onClick={() => insert(f.token)} sx={fieldChipSx} />
                                </Tooltip>
                            ))}
                        </Box>
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 1 }}>
                            Type any fixed text around the fields. A field with no value is left out, with the separator before it.
                        </Typography>
                    </Box>

                    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        <Box>
                            <Typography component="label" htmlFor={`${bodyId}-style`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                Write names
                            </Typography>
                            <TextField
                                id={`${bodyId}-style`}
                                select
                                fullWidth
                                size="small"
                                value={format.style}
                                onChange={(e) => onChange({ ...format, style: e.target.value as FileNameStyle })}
                                slotProps={{ select: { renderValue: (v) => FILE_NAME_STYLE_LABELS[v as FileNameStyle] } }}
                                sx={inputSx}
                            >
                                {FILE_NAME_STYLES.map((style) => (
                                    <MenuItem key={style} value={style} sx={{ fontSize: '0.85rem' }}>
                                        {FILE_NAME_STYLE_LABELS[style]}
                                        <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)', ml: 1, fontSize: '0.75rem' }}>
                                            {STYLE_EXAMPLES[style]}
                                        </Box>
                                    </MenuItem>
                                ))}
                            </TextField>
                            <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 0.4 }}>
                                For names and titles. Numbers and dates always keep letters, digits and hyphens.
                            </Typography>
                        </Box>

                        <Box sx={{ borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)', p: 1.5 }}>
                            <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--crm-slate-600)', mb: 0.75 }}>
                                Preview
                            </Typography>
                            {previews.map((p) => (
                                <Box key={p.caption ?? 'one'} sx={{ '& + &': { mt: 1 } }}>
                                    {p.caption && <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>{p.caption}</Typography>}
                                    <Typography sx={{ ...monoSx, fontWeight: 700, color: 'var(--crm-slate-900)' }}>{p.name}</Typography>
                                </Box>
                            ))}
                            {numberHidden && (
                                <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 1 }}>
                                    {info.label} numbers are hidden until the Numbering tab has a series for them, so the number is left out.
                                </Typography>
                            )}
                        </Box>

                        <Box>
                            <Button
                                size="small"
                                variant="outlined"
                                startIcon={<RestartAltRoundedIcon />}
                                sx={secondaryButtonSx}
                                disabled={isDefault}
                                onClick={() => onChange(defaultFileNameFormat(document))}
                            >
                                Reset to default
                            </Button>
                        </Box>
                    </Box>
                </Box>
            )}
        </Box>
    );
}

/**
 * Admin → Document Series › File names (Jira CRM-572): the name each kind of record file (the PDFs) is saved under,
 * for downloads, prints and email attachments alike. Saved as the company setting `documents.fileNames`; the server
 * builds every name with the same core (`@/lib/file-names`) this page previews with.
 */
export function FileNamesPanel({ tabs, onDirtyChange }: { tabs: React.ReactNode; onDirtyChange: (dirty: boolean) => void }) {
    useDisplayFormats(); // previews and "Last changed … on …" follow an admin's format change
    const { query, save } = useAdminSetting<FileNameSettings>(DOCUMENT_FILE_NAMES_SETTING_KEY);
    const series = useDocumentSeries();
    const [draft, setDraft] = useState<FileNameSettings | null>(null);
    const [open, setOpen] = useState<FileNameDocument | null>('QUOTATION');
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save (React's "adjust state while rendering" pattern).
    const saved = query.data?.value;
    const [syncedFrom, setSyncedFrom] = useState<FileNameSettings | undefined>(undefined);
    if (saved && saved !== syncedFrom) {
        setSyncedFrom(saved);
        setDraft(saved);
    }

    const dirty = Boolean(draft && saved && FILE_NAME_DOCUMENTS.some((d) => !sameFormat(draft[d], saved[d])));
    const issues = useMemo(
        () => Object.fromEntries(FILE_NAME_DOCUMENTS.map((d) => [d, draft ? fileNamePatternIssues(d, draft[d].pattern) : []])) as Record<FileNameDocument, string[]>,
        [draft],
    );
    const hasErrors = FILE_NAME_DOCUMENTS.some((d) => issues[d].length > 0);
    const today = (businessWallClock(new Date()) ?? new Date().toISOString()).slice(0, 10);

    useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
    // Warn before leaving with unsaved changes, and keep the page mounted if the session ends mid-edit.
    useEffect(() => {
        if (!dirty) return;
        const releaseUnsavedWork = holdUnsavedWork();
        const handler = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', handler);
        return () => {
            window.removeEventListener('beforeunload', handler);
            releaseUnsavedWork();
        };
    }, [dirty]);

    const shownSeries = new Set(series.data?.series.map((s) => s.module) ?? []);
    const quoteSample = draft ? `${buildFileName('QUOTATION', draft.QUOTATION, samplesFor('QUOTATION', series.data, today)[0].values)}.pdf` : '';

    const onSave = async () => {
        if (!draft) return;
        try {
            await save.mutateAsync(draft);
            setToast({ open: true, message: 'File names saved. Files made from now on use them.', severity: 'success' });
        } catch (err) {
            setToast({ open: true, message: errorMessage(err), severity: 'error' });
        }
    };

    const setFormat = (document: FileNameDocument, format: FileNameFormat) => setDraft((d) => (d ? { ...d, [document]: format } : d));
    const changedBy = query.data?.updatedBy ? findCrmUser(query.data.updatedBy)?.name || query.data.updatedBy : null;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <DocumentSeriesHeader
                icon={<InsertDriveFileOutlinedIcon />}
                description={
                    <>
                        Choose the name each document is saved under when it&apos;s downloaded, printed or emailed
                        {quoteSample && (
                            <>
                                , e.g.{' '}
                                <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--crm-text-blue-700)' }}>
                                    {quoteSample}
                                </Box>
                            </>
                        )}
                    </>
                }
                dirty={dirty}
                saving={save.isPending}
                blockedReason={hasErrors ? 'Fix the highlighted file names first' : null}
                onCancel={() => saved && setDraft(saved)}
                onSave={onSave}
            />

            {tabs}

            {query.isError && !draft ? (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(query.error, 'Could not load the file names.')}
                </Alert>
            ) : (
                <>
                    <Alert severity="info" icon={<InfoOutlinedIcon fontSize="small" />} sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        The same name is used for a download, a print and an email attachment. Changes apply to files made after saving; files already
                        downloaded or sent keep their names. Characters a file name can&apos;t hold are replaced, and long names are shortened.
                    </Alert>

                    <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                        <Box sx={panelHeaderSx}>
                            <Typography sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>File names</Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                Open a document to change its name. Fields in {'{ }'} are filled in from the record; the preview uses a sample record.
                            </Typography>
                        </Box>
                        {!draft || !saved ? (
                            <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
                                {FILE_NAME_DOCUMENTS.map((d) => (
                                    <Skeleton key={d} variant="rounded" height={36} />
                                ))}
                            </Box>
                        ) : (
                            FILE_NAME_DOCUMENTS.map((document) => (
                                <FileNameRow
                                    key={document}
                                    document={document}
                                    format={draft[document]}
                                    savedFormat={saved[document]}
                                    issues={issues[document]}
                                    open={open === document}
                                    samples={samplesFor(document, series.data, today)}
                                    numberHidden={Boolean(series.data) && document !== 'SUB_OPPORTUNITY' && !shownSeries.has(SERIES_OF[document])}
                                    onToggle={() => setOpen((o) => (o === document ? null : document))}
                                    onChange={(format) => setFormat(document, format)}
                                />
                            ))
                        )}
                    </Box>

                    {changedBy && query.data?.updatedAt && (
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)', textAlign: 'right' }}>
                            Last changed by {changedBy} on {fmtInstant(query.data.updatedAt)}
                        </Typography>
                    )}
                </>
            )}

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
