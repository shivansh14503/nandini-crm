'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Typography, useMediaQuery, useTheme } from '@mui/material';
import { Select } from '@/components/common/Select';
import SwapHorizRoundedIcon from '@mui/icons-material/SwapHorizRounded';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { errorMessage, PillTabs, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePdfDocumentPreview, usePdfTemplate, usePdfTemplateVersion, usePdfTemplateVersions } from '@/hooks/queries/usePdfTemplates';
import { diffDocuments, type DocumentChange, type DocumentChangeArea, type PdfDocument } from '@/lib/pdf-document';
import type { PdfModule } from '@/types/pdfTemplate.types';
import { pdfViewerUrl } from '@/utils/pdfViewerUrl';
import { StatusChip } from './PdfTemplateChips';

/** A side of the comparison: a published version's number, or the unpublished draft. */
export type CompareSide = number | 'draft';

const sideKey = (side: CompareSide) => String(side);
const parseSide = (value: string): CompareSide => (value === 'draft' ? 'draft' : Number(value));

/** The document of one side: a version (loaded by number) or the template's draft. */
function useSideDocument(templateId: string, side: CompareSide) {
    const template = usePdfTemplate(templateId);
    const version = usePdfTemplateVersion(templateId, side === 'draft' ? undefined : side);
    if (side === 'draft') {
        return { document: template.data?.draft ?? undefined, previewKey: `draft:${template.data?.updatedAt ?? ''}`, error: template.error };
    }
    return { document: version.data?.document, previewKey: `v${side}`, error: version.error };
}

function PdfPane({ module, templateId, side, label }: { module: PdfModule; templateId: string; side: CompareSide; label: string }) {
    const { document, previewKey, error } = useSideDocument(templateId, side);
    const preview = usePdfDocumentPreview(module, templateId, previewKey, document);
    const url = useMemo(() => (preview.data ? URL.createObjectURL(preview.data) : null), [preview.data]);
    useEffect(() => () => {
        if (url) URL.revokeObjectURL(url);
    }, [url]);
    const failed = error ?? preview.error;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, flex: 1, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflow: 'hidden' }}>
            <Box sx={{ px: 1.5, py: 0.75, fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)', backgroundColor: 'var(--mui-palette-background-subtle)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>{label}</Box>
            <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--mui-palette-background-default)' }}>
                {failed ? (
                    <Box sx={{ p: 2 }}>
                        <ErrorAlert error={errorMessage(failed, 'The preview could not be generated.')} />
                    </Box>
                ) : url ? (
                    <Box component="iframe" title={`${label} preview`} src={pdfViewerUrl(url)} sx={{ flex: 1, minHeight: 0, border: 0, width: '100%' }} />
                ) : (
                    <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, color: 'var(--mui-palette-text-secondary)', fontSize: '0.85rem' }}>
                        <CircularProgress size={20} /> Generating preview…
                    </Box>
                )}
            </Box>
        </Box>
    );
}

const KIND_TONES: Record<DocumentChange['kind'], 'active' | 'inactive' | 'default' | 'neutral'> = { added: 'active', removed: 'inactive', changed: 'default', moved: 'neutral' };
const KIND_LABELS: Record<DocumentChange['kind'], string> = { added: 'Added', removed: 'Removed', changed: 'Changed', moved: 'Moved' };
const AREA_LABELS: Record<DocumentChangeArea, string> = { Page: 'Page setup', Theme: 'Theme and company details', Header: 'Header', Body: 'Body', Footer: 'Footer' };

function ChangeList({ templateId, from, to }: { templateId: string; from: CompareSide; to: CompareSide }) {
    const a = useSideDocument(templateId, from);
    const b = useSideDocument(templateId, to);
    const changes = useMemo(() => (a.document && b.document ? diffDocuments(a.document as PdfDocument, b.document as PdfDocument) : null), [a.document, b.document]);
    if (!changes) {
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'var(--mui-palette-text-secondary)', fontSize: '0.82rem', p: 1 }}>
                <CircularProgress size={16} /> Comparing…
            </Box>
        );
    }
    if (changes.length === 0) {
        return <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)', p: 1 }}>No differences: both print the same layout.</Typography>;
    }
    const areas = [...new Set(changes.map((c) => c.area))];
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {areas.map((area) => (
                <Box key={area}>
                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--mui-palette-text-secondary)', mb: 0.5 }}>{AREA_LABELS[area]}</Typography>
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                        {changes
                            .filter((c) => c.area === area)
                            .map((c, i) => (
                                <Box component="li" key={`${area}-${i}`} sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>
                                    <StatusChip tone={KIND_TONES[c.kind]}>{KIND_LABELS[c.kind]}</StatusChip>
                                    <Box component="span" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                                        {c.label}
                                    </Box>
                                    {c.detail && (
                                        <Box component="span" sx={{ color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                            {c.detail}
                                        </Box>
                                    )}
                                </Box>
                            ))}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

/**
 * Two versions of a template side by side (CRM-367): each printed with sample data, and the list of what changed from
 * the first to the second (page setup, theme, sections and blocks). On phones the two PDFs and the list are tabs.
 * Mount it when it opens: the pickers start on `initialFrom` / `initialTo`.
 */
export function PdfVersionCompareDialog({
    templateId,
    module,
    open,
    initialFrom,
    initialTo,
    onClose,
}: {
    templateId: string;
    module: PdfModule;
    open: boolean;
    initialFrom: CompareSide;
    initialTo: CompareSide;
    onClose: () => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('md'));
    const template = usePdfTemplate(templateId);
    const versions = usePdfTemplateVersions(templateId);
    const [from, setFrom] = useState<CompareSide>(initialFrom);
    const [to, setTo] = useState<CompareSide>(initialTo);
    const [tab, setTab] = useState<'from' | 'to' | 'changes'>('changes');

    const options = useMemo(() => {
        const list: { value: CompareSide; label: string }[] = [];
        if (template.data?.draft) list.push({ value: 'draft', label: 'Unpublished draft' });
        for (const v of versions.data ?? []) list.push({ value: v.versionNo, label: `Version ${v.versionNo}${v.isPublished ? ' (printing)' : ''}` });
        return list;
    }, [template.data?.draft, versions.data]);
    const labelOf = (side: CompareSide) => options.find((o) => o.value === side)?.label ?? (side === 'draft' ? 'Unpublished draft' : `Version ${side}`);

    const picker = (label: string, value: CompareSide, onChange: (side: CompareSide) => void) => (
        <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 210 }, flex: { xs: '1 1 140px', sm: '0 0 auto' } }}>
            <InputLabel>{label}</InputLabel>
            <Select label={label} value={options.length ? sideKey(value) : ''} onChange={(e) => onChange(parseSide(String(e.target.value)))}>
                {options.map((o) => (
                    <MenuItem key={sideKey(o.value)} value={sideKey(o.value)}>
                        {o.label}
                    </MenuItem>
                ))}
            </Select>
        </FormControl>
    );

    return (
        <Dialog open={open} onClose={onClose} fullScreen={phone} maxWidth="xl" fullWidth slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', height: phone ? '100%' : '92vh' } } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700, pb: 1 }}>
                Compare versions
                <Typography component="span" sx={{ display: 'block', fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', fontWeight: 500 }}>
                    {template.data?.name} · sample data
                </Typography>
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0, pb: 1 }}>
                {versions.error && <ErrorAlert error={errorMessage(versions.error, 'The versions could not be loaded.')} />}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', pt: 0.5 }}>
                    {picker('From', from, setFrom)}
                    <Button
                        size="small"
                        variant="outlined"
                        aria-label="Swap the two versions"
                        onClick={() => {
                            setFrom(to);
                            setTo(from);
                        }}
                        sx={{ ...secondaryButtonSx, minWidth: 40, height: 40, px: 1 }}
                    >
                        <SwapHorizRoundedIcon sx={{ fontSize: 20 }} />
                    </Button>
                    {picker('To', to, setTo)}
                </Box>
                {phone ? (
                    <>
                        <PillTabs
                            items={[
                                { key: 'changes', label: 'Changes' },
                                { key: 'from', label: labelOf(from) },
                                { key: 'to', label: labelOf(to) },
                            ]}
                            value={tab}
                            onChange={setTab}
                        />
                        <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: tab === 'changes' ? 'auto' : 'hidden' }}>
                            {tab === 'changes' && <ChangeList templateId={templateId} from={from} to={to} />}
                            {tab === 'from' && <PdfPane module={module} templateId={templateId} side={from} label={labelOf(from)} />}
                            {tab === 'to' && <PdfPane module={module} templateId={templateId} side={to} label={labelOf(to)} />}
                        </Box>
                    </>
                ) : (
                    <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(240px, 300px)', gap: 1.5 }}>
                        <PdfPane module={module} templateId={templateId} side={from} label={labelOf(from)} />
                        <PdfPane module={module} templateId={templateId} side={to} label={labelOf(to)} />
                        <Box sx={{ minHeight: 0, overflowY: 'auto', border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', p: 1.5 }}>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)', mb: 1 }}>What changed</Typography>
                            <ChangeList templateId={templateId} from={from} to={to} />
                        </Box>
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
