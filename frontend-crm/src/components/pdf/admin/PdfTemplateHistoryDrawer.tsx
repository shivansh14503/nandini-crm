'use client';

import React, { useState } from 'react';
import {
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Drawer,
    IconButton,
    ListItemIcon,
    ListItemText,
    Menu,
    MenuItem,
    Skeleton,
    Tooltip,
    Typography,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import CompareArrowsRoundedIcon from '@mui/icons-material/CompareArrowsRounded';
import RestoreRoundedIcon from '@mui/icons-material/RestoreRounded';
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded';
import PublishRoundedIcon from '@mui/icons-material/PublishRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { AuditTrailTimeline } from '@/components/common/Drawer/AuditTrailTimeline';
import { ClampedText } from '@/components/common/ClampedText';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { errorMessage, PillTabs, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePdfTemplate, usePdfTemplateVersions, useRestorePdfTemplateVersion } from '@/hooks/queries/usePdfTemplates';
import { ApiClientError } from '@/services/apiClient';
import type { PdfTemplate, PdfTemplateListItem, PdfTemplateVersionItem } from '@/types/pdfTemplate.types';
import { fmtInstant, useDisplayFormats } from '@/utils/formats';
import { StatusChip } from './PdfTemplateChips';
import { PdfVersionCompareDialog, type CompareSide } from './PdfVersionCompareDialog';

/** Opened from the builder: restoring replaces what is open there, so the builder takes the result. */
export interface HistoryBuilderLink {
    /** The builder's concurrency token (it may be newer than the list's). */
    version: number;
    hasUnsavedChanges: boolean;
    onRestored: (template: PdfTemplate) => void;
}

type HistoryTab = 'versions' | 'changes';

const smallButtonSx = { ...secondaryButtonSx, height: 30, fontSize: '0.75rem', px: 1.25 } as const;

/**
 * Right-side drawer with one PDF template's history (full width on phones). **Versions** (CRM-367): every published
 * version, newest first, with who, when and its note; compare any two side by side, restore one into the draft or
 * publish it again. **Change log**: the audit trail (created, saved, published, activated, set as default…).
 */
export function PdfTemplateHistoryDrawer({ template, onClose, builder }: { template: PdfTemplateListItem | null; onClose: () => void; builder?: HistoryBuilderLink }) {
    useDisplayFormats(); // times follow the company format
    const [tab, setTab] = useState<HistoryTab>('versions');
    const [compare, setCompare] = useState<{ from: CompareSide; to: CompareSide } | null>(null);
    const [restoreMenu, setRestoreMenu] = useState<{ anchor: HTMLElement; versionNo: number } | null>(null);
    const [restoring, setRestoring] = useState<{ versionNo: number; publish: boolean } | null>(null);
    const [restoreError, setRestoreError] = useState<string | null>(null);
    const detail = usePdfTemplate(template?.id);
    const versions = usePdfTemplateVersions(template?.id);
    const restore = useRestorePdfTemplateVersion();

    const current = detail.data;
    const published = versions.data?.find((v) => v.isPublished);
    const editable = Boolean(template && !template.isSystem);

    const close = () => {
        setCompare(null);
        setTab('versions');
        onClose();
    };

    /** Compare a version with the draft when there is one, else with the version that prints (or the one before it). */
    const compareTargets = (v: PdfTemplateVersionItem): { from: CompareSide; to: CompareSide } => {
        if (current?.draft) return { from: v.versionNo, to: 'draft' };
        if (!v.isPublished && published) return { from: v.versionNo, to: published.versionNo };
        const older = versions.data?.find((o) => o.versionNo < v.versionNo);
        return older ? { from: older.versionNo, to: v.versionNo } : { from: v.versionNo, to: v.versionNo };
    };

    const confirmRestore = async () => {
        if (!template || !restoring || !current) return;
        setRestoreError(null);
        try {
            const result = await restore.mutateAsync({ id: template.id, versionNo: restoring.versionNo, version: builder?.version ?? current.version, publish: restoring.publish });
            setRestoring(null);
            builder?.onRestored(result);
            if (builder) close();
        } catch (err) {
            setRestoreError(
                err instanceof ApiClientError && err.status === 409
                    ? 'This template was changed by someone else meanwhile. Close this, reload the template and try again.'
                    : errorMessage(err, 'The version could not be restored.'),
            );
        }
    };

    const restoreText = (r: { versionNo: number; publish: boolean }) => {
        const printing = current?.publishedVersionNo ?? published?.versionNo;
        const lost = [current?.draft ? 'the current draft is replaced' : '', builder?.hasUnsavedChanges ? 'your unsaved changes in the builder are lost' : ''].filter(Boolean);
        const lostText = lost.length ? ` Note: ${lost.join(' and ')}.` : '';
        return r.publish
            ? `PDFs print version ${r.versionNo}'s layout from now on, published as version ${(versions.data?.[0]?.versionNo ?? 0) + 1}. Every version stays in the history.${lostText}`
            : `Version ${r.versionNo} opens in the builder as a draft. PDFs keep printing version ${printing} until you publish it.${lostText}`;
    };

    return (
        <Drawer
            anchor="right"
            open={Boolean(template)}
            onClose={close}
            slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 }, maxWidth: '100%', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <Box
                sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.75,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1.25,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                    position: 'sticky',
                    top: 0,
                    zIndex: 1,
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>History</Typography>
                        <Typography component="h2" sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)', wordBreak: 'break-word' }}>
                            {template?.name}
                        </Typography>
                    </Box>
                    <Tooltip title="Close">
                        <IconButton
                            size="small"
                            onClick={close}
                            aria-label="Close"
                            sx={{
                                width: 34,
                                height: 34,
                                color: 'var(--mui-palette-text-secondary)',
                                '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                            }}
                        >
                            <CloseRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Box>
                <PillTabs<HistoryTab>
                    items={[
                        { key: 'versions', label: 'Versions', count: versions.data?.length },
                        { key: 'changes', label: 'Change log' },
                    ]}
                    value={tab}
                    onChange={setTab}
                />
            </Box>

            <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
                {template && tab === 'changes' && <AuditTrailTimeline entityType="pdf-templates" entityId={template.id} />}
                {template && tab === 'versions' && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                        {versions.error && <ErrorAlert error={errorMessage(versions.error, 'The versions could not be loaded.')} />}
                        {!versions.data && !versions.error && [0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={84} />)}

                        {current?.draft && (
                            <VersionCard
                                title="Unpublished draft"
                                chip={<StatusChip tone="custom">Draft</StatusChip>}
                                meta={[current.draftSavedBy && `by ${current.draftSavedBy}`, current.draftSavedAt && fmtInstant(current.draftSavedAt)].filter(Boolean).join(' · ')}
                                note="Saved changes that don't print yet. Publish them from the builder."
                            >
                                {published && (
                                    <Button size="small" variant="outlined" startIcon={<CompareArrowsRoundedIcon sx={{ fontSize: 16 }} />} onClick={() => setCompare({ from: published.versionNo, to: 'draft' })} sx={smallButtonSx}>
                                        Compare with v{published.versionNo}
                                    </Button>
                                )}
                            </VersionCard>
                        )}

                        {versions.data?.map((v) => (
                            <VersionCard
                                key={v.versionNo}
                                title={`Version ${v.versionNo}`}
                                chip={v.isPublished ? <StatusChip tone="active">Printing</StatusChip> : undefined}
                                meta={`by ${v.createdBy} · ${fmtInstant(v.createdAt)}`}
                                note={v.note}
                            >
                                {versions.data.length > 1 || current?.draft ? (
                                    <Button size="small" variant="outlined" startIcon={<CompareArrowsRoundedIcon sx={{ fontSize: 16 }} />} onClick={() => setCompare(compareTargets(v))} sx={smallButtonSx}>
                                        Compare
                                    </Button>
                                ) : null}
                                {editable && (
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        startIcon={<RestoreRoundedIcon sx={{ fontSize: 16 }} />}
                                        endIcon={<ExpandMoreRoundedIcon sx={{ fontSize: 16 }} />}
                                        aria-haspopup="menu"
                                        onClick={(e) => setRestoreMenu({ anchor: e.currentTarget, versionNo: v.versionNo })}
                                        sx={smallButtonSx}
                                    >
                                        Restore
                                    </Button>
                                )}
                            </VersionCard>
                        ))}
                        {versions.data && (
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                Each Publish adds a version. Version 1 of a template made before version history is the layout it had then.
                            </Typography>
                        )}
                    </Box>
                )}
            </Box>

            <Menu anchorEl={restoreMenu?.anchor} open={Boolean(restoreMenu)} onClose={() => setRestoreMenu(null)}>
                <MenuItem
                    onClick={() => {
                        setRestoreError(null);
                        setRestoring(restoreMenu && { versionNo: restoreMenu.versionNo, publish: false });
                        setRestoreMenu(null);
                    }}
                >
                    <ListItemIcon>
                        <EditNoteRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary="Restore as a draft" secondary="Open it in the builder; PDFs don't change yet" />
                </MenuItem>
                <MenuItem
                    disabled={restoreMenu?.versionNo === published?.versionNo}
                    onClick={() => {
                        setRestoreError(null);
                        setRestoring(restoreMenu && { versionNo: restoreMenu.versionNo, publish: true });
                        setRestoreMenu(null);
                    }}
                >
                    <ListItemIcon>
                        <PublishRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary="Restore and publish" secondary="PDFs print it again from now on" />
                </MenuItem>
            </Menu>

            <Dialog open={Boolean(restoring)} onClose={() => !restore.isPending && setRestoring(null)} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '12px' } } }}>
                <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>{restoring?.publish ? `Publish version ${restoring.versionNo} again?` : `Restore version ${restoring?.versionNo} as a draft?`}</DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>{restoring && restoreText(restoring)}</Typography>
                    {restoreError && <ErrorAlert error={restoreError} />}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button variant="outlined" onClick={() => setRestoring(null)} disabled={restore.isPending} sx={secondaryButtonSx}>
                        Cancel
                    </Button>
                    <Button
                        variant="contained"
                        disabled={restore.isPending}
                        startIcon={restore.isPending ? <CircularProgress size={14} sx={{ color: '#fff' }} /> : restoring?.publish ? <PublishRoundedIcon /> : <RestoreRoundedIcon />}
                        onClick={() => void confirmRestore()}
                        sx={primaryButtonSx}
                    >
                        {restoring?.publish ? 'Publish' : 'Restore'}
                    </Button>
                </DialogActions>
            </Dialog>

            {template && compare && (
                <PdfVersionCompareDialog templateId={template.id} module={template.module} open initialFrom={compare.from} initialTo={compare.to} onClose={() => setCompare(null)} />
            )}
        </Drawer>
    );
}

function VersionCard({ title, chip, meta, note, children }: { title: string; chip?: React.ReactNode; meta: string; note?: string; children?: React.ReactNode }) {
    return (
        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.75, backgroundColor: 'var(--mui-palette-background-paper)' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{title}</Typography>
                {chip}
            </Box>
            {meta && <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{meta}</Typography>}
            {note && <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)' }}>{note}</ClampedText>}
            {children && <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.25 }}>{children}</Box>}
        </Box>
    );
}
