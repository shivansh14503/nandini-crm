'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Skeleton,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded';
import { ClampedText } from '@/components/common/ClampedText';
import { LongTextInput } from '@/components/forms/LongTextInput';
import {
    Badge,
    ConfirmDeleteDialog,
    DragHandle,
    errorMessage,
    inputSx,
    panelHeaderSx,
    primaryButtonSx,
    secondaryButtonSx,
    surfaceSx,
} from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { useFormConfigsQuery } from '@/hooks/queries/useFormConfigs';
import { formConfigService } from '@/services/formConfig.service';
import type { DropdownOptionDto } from '@/types/formConfig.types';
import { OPTION_DESCRIPTION_META_KEY } from '@/types/quotation.types';
import { findCategory } from '@/utils/formConfig';

/** The two dropdowns the library edits (backend TERMS_LIBRARY_CATEGORY_KEYS); the quotation form fills its text from them. */
const LISTS = [
    {
        categoryKey: 'quote_terms_template',
        title: 'Terms & Condition templates',
        noun: 'terms template',
        description: 'Picking one on a quotation fills Terms & Condition Description with its text, which the user can still edit.',
    },
    {
        categoryKey: 'quote_payment_terms',
        title: 'Payment Terms',
        noun: 'payment term',
        description: 'Picking one on a quotation fills Payment Terms Description with its text, which the user can still edit.',
    },
] as const;

type Notify = (text: string, severity?: 'success' | 'error') => void;

const textOf = (option: DropdownOptionDto): string => {
    const text = option.meta?.[OPTION_DESCRIPTION_META_KEY];
    return typeof text === 'string' ? text : '';
};

/** The option's meta with `text` as its description (other keys kept; blank text removes it). */
function metaWithText(option: DropdownOptionDto | null, text: string): Record<string, unknown> | null {
    const meta: Record<string, unknown> = { ...(option?.meta ?? {}) };
    if (text.trim()) meta[OPTION_DESCRIPTION_META_KEY] = text.trim();
    else delete meta[OPTION_DESCRIPTION_META_KEY];
    return Object.keys(meta).length > 0 ? meta : null;
}

/**
 * Admin › Quotation Settings › Terms library (SAL-01, Jira CRM-297): the quotation's Terms & Condition templates and
 * Payment Terms with their text (long text, no limit). They are the options of the two dropdowns the quotation form
 * uses (same keys, same records), so Form Builder › Dropdowns shows the same list; a Sales setup admin may edit them here.
 */
export function TermsLibraryPanel() {
    const configs = useFormConfigsQuery();
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
    const notify: Notify = (text, severity = 'success') => setBanner({ severity, text });

    if (configs.isError) return <Alert severity="error">{errorMessage(configs.error, "Couldn't load the terms.")}</Alert>;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}
            {LISTS.map((list) => {
                const category = findCategory(configs.data, list.categoryKey);
                return configs.isPending ? (
                    <Skeleton key={list.categoryKey} variant="rounded" height={180} sx={{ borderRadius: '12px' }} />
                ) : !category ? (
                    <Alert key={list.categoryKey} severity="warning">
                        The {list.title} dropdown is missing. Restore it in Form Builder › Dropdowns.
                    </Alert>
                ) : (
                    <TermsList key={list.categoryKey} list={list} options={category.options} notify={notify} />
                );
            })}
        </Box>
    );
}

function TermsList({ list, options, notify }: { list: (typeof LISTS)[number]; options: DropdownOptionDto[]; notify: Notify }) {
    const items = useMemo(() => [...options].sort((a, b) => a.sortOrder - b.sortOrder), [options]);
    const [editing, setEditing] = useState<DropdownOptionDto | 'new' | null>(null);
    const [deleting, setDeleting] = useState<DropdownOptionDto | null>(null);
    const [busy, setBusy] = useState(false);

    const run = async (work: () => Promise<unknown>, done: string) => {
        setBusy(true);
        try {
            await work();
            notify(done);
            return true;
        } catch (err) {
            notify(errorMessage(err), 'error');
            return false;
        } finally {
            setBusy(false);
        }
    };

    const { orderedItems, getRowDragProps } = useDragReorder({
        items,
        canDrag: !busy,
        onReorder: (orderedIds) => void run(() => formConfigService.reorderOptions(list.categoryKey, orderedIds), `${list.title} reordered.`),
    });

    // One default: the quotation form starts on it. Picking another clears the old one; picking it again clears it.
    const toggleDefault = (option: DropdownOptionDto) =>
        void run(async () => {
            if (option.isDefault) return formConfigService.updateOption(option.id, { isDefault: false });
            for (const other of items.filter((o) => o.isDefault && o.id !== option.id)) await formConfigService.updateOption(other.id, { isDefault: false });
            return formConfigService.updateOption(option.id, { isDefault: true });
        }, option.isDefault ? `${option.label} is no longer the default.` : `New quotations start with ${option.label}.`);

    const save = async (name: string, text: string) => {
        const target = editing === 'new' ? null : editing;
        const ok = await run(
            () =>
                target
                    ? formConfigService.updateOption(target.id, { ...(name !== target.label ? { label: name } : {}), meta: metaWithText(target, text) })
                    : formConfigService.addOption(list.categoryKey, { value: name, meta: metaWithText(null, text) }),
            target ? `${name} saved.` : `${name} added.`,
        );
        if (ok) setEditing(null);
    };

    const remove = async () => {
        if (!deleting) return;
        const ok = await run(() => formConfigService.deleteOption(deleting.id), `${deleting.label} deleted.`);
        if (ok) setDeleting(null);
    };

    return (
        <Box component="section" aria-label={list.title} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        {list.title}
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {list.description} Drag a row by its grip to change the order.
                    </Typography>
                </Box>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                    onClick={() => setEditing('new')}
                    disabled={busy}
                    sx={{ ...secondaryButtonSx, flexShrink: 0, minHeight: 32 }}
                >
                    Add {list.noun}
                </Button>
            </Box>

            {orderedItems.length === 0 ? (
                <Typography sx={{ px: 2, py: 3, fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>None yet. Add the first one.</Typography>
            ) : (
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {orderedItems.map((option, index) => {
                        const text = textOf(option);
                        return (
                            <Box
                                component="li"
                                key={option.id}
                                {...getRowDragProps(option)}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    gap: 1.25,
                                    px: { xs: 1.5, md: 2 },
                                    py: 1.25,
                                    minWidth: 0,
                                    borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
                                    backgroundColor: option.isActive ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                }}
                            >
                                <Box sx={{ pt: 0.25 }}>
                                    <DragHandle title="Drag to reorder" />
                                </Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                        <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                            {option.label}
                                        </Typography>
                                        {option.isDefault && <Badge tone="active">Default</Badge>}
                                        {!option.isActive && <Badge tone="neutral">Archived</Badge>}
                                        {option.isSystem && <Badge tone="system">Built-in</Badge>}
                                    </Box>
                                    {text ? (
                                        <ClampedText sx={{ mt: 0.5, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', whiteSpace: 'pre-wrap' }}>{text}</ClampedText>
                                    ) : (
                                        <Typography sx={{ mt: 0.5, fontSize: '0.8rem', color: 'var(--mui-palette-text-muted)' }}>No text: the description stays empty.</Typography>
                                    )}
                                </Box>
                                <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                                    <Tooltip title={option.isDefault ? 'Default for new quotations (click to clear)' : 'Make it the default for new quotations'}>
                                        <span>
                                            <IconButton
                                                size="small"
                                                aria-label={option.isDefault ? `Clear ${option.label} as default` : `Make ${option.label} the default`}
                                                onClick={() => toggleDefault(option)}
                                                disabled={busy || !option.isActive}
                                                sx={{ ...iconButtonSx, color: option.isDefault ? 'var(--crm-text-blue-600)' : iconButtonSx.color }}
                                            >
                                                {option.isDefault ? <StarRoundedIcon fontSize="small" /> : <StarBorderRoundedIcon fontSize="small" />}
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <Tooltip title="Edit">
                                        <IconButton size="small" aria-label={`Edit ${option.label}`} onClick={() => setEditing(option)} disabled={busy} sx={iconButtonSx}>
                                            <EditOutlinedIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                    {!option.isSystem && (
                                        <Tooltip title="Delete">
                                            <IconButton size="small" aria-label={`Delete ${option.label}`} onClick={() => setDeleting(option)} disabled={busy} sx={deleteButtonSx}>
                                                <DeleteOutlineRoundedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                </Box>
                            </Box>
                        );
                    })}
                </Box>
            )}

            {editing && (
                <TermDialog
                    title={editing === 'new' ? `Add ${list.noun}` : `Edit ${list.noun}`}
                    option={editing === 'new' ? null : editing}
                    takenNames={items.filter((o) => editing === 'new' || o.id !== editing.id).map((o) => o.label.trim().toLowerCase())}
                    busy={busy}
                    onSave={(name, text) => void save(name, text)}
                    onClose={() => setEditing(null)}
                />
            )}
            <ConfirmDeleteDialog
                open={Boolean(deleting)}
                title={`Delete ${deleting?.label ?? ''}?`}
                confirmDisabled={busy}
                onConfirm={() => void remove()}
                onClose={() => setDeleting(null)}
            >
                Quotations that already use it keep its name and their own text. New quotations can no longer pick it, and a company default set to it
                goes back to the Form Builder default.
            </ConfirmDeleteDialog>
        </Box>
    );
}

const iconButtonSx = {
    width: 32,
    height: 32,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

const deleteButtonSx = {
    ...iconButtonSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

function TermDialog({
    title,
    option,
    takenNames,
    busy,
    onSave,
    onClose,
}: {
    title: string;
    option: DropdownOptionDto | null;
    takenNames: string[];
    busy: boolean;
    onSave: (name: string, text: string) => void;
    onClose: () => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [name, setName] = useState(option?.label ?? '');
    const [text, setText] = useState(option ? textOf(option) : '');
    const trimmed = name.trim();
    const nameError = !trimmed ? 'Name is required.' : trimmed.length > 200 ? 'Name cannot exceed 200 characters.' : takenNames.includes(trimmed.toLowerCase()) ? 'This name is already in the list.' : null;
    const changed = !option || trimmed !== option.label || text.trim() !== textOf(option);

    return (
        <Dialog open onClose={onClose} fullScreen={phone} maxWidth="sm" fullWidth slotProps={{ paper: { sx: phone ? undefined : { borderRadius: '12px' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{title}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <TextField
                    label="Name"
                    size="small"
                    fullWidth
                    required
                    autoFocus={!option}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={option?.isSystem}
                    error={Boolean(name) && Boolean(nameError)}
                    helperText={option?.isSystem ? 'A built-in option keeps its name.' : name && nameError ? nameError : 'Shown in the quotation dropdown. Renaming it renames it on saved quotations too.'}
                    sx={inputSx}
                />
                <LongTextInput
                    label="Text"
                    inputLabel="Text"
                    value={text}
                    onChange={setText}
                    helperText="Filled into the quotation's description when this is picked."
                />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => onSave(trimmed, text)} disabled={busy || Boolean(nameError) || !changed} sx={primaryButtonSx}>
                    {busy ? 'Saving…' : 'Save'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
