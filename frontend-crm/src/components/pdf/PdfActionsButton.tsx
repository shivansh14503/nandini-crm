'use client';

import React, { useMemo, useState } from 'react';
import {
    Box,
    Button,
    CircularProgress,
    Divider,
    IconButton,
    ListItemIcon,
    ListItemText,
    ListSubheader,
    Menu,
    MenuItem,
    Tooltip,
} from '@mui/material';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import DownloadIcon from '@mui/icons-material/Download';
import PrintIcon from '@mui/icons-material/Print';
import RadioButtonCheckedIcon from '@mui/icons-material/RadioButtonChecked';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import { AppToast } from '@/components/common/AppToast';
import { usePdfTemplates, usePrintButtons } from '@/hooks/queries/usePdfTemplates';
import { DEFAULT_PRINT_BUTTON_LABEL, type PdfModule, type PdfRecordKind } from '@/types/pdfTemplate.types';
import { usePdfActions } from './usePdfActions';
import { linkedTemplateChoices, useSelectedPdfTemplate } from './useSelectedPdfTemplate';
import { useRecordEditable } from '@/components/common/RecordEditAccess';

export interface PdfActionsButtonProps {
    module: PdfModule;
    recordId: string | undefined;
    /** `split` (page headers) or a compact `icon` button (drawer headers). */
    variant?: 'split' | 'icon';
    disabled?: boolean;
    /** The templates this record may print with (a quotation's issuing company's, CRM-359); empty = every active one. */
    linkedTemplateIds?: readonly string[];
    /** A record printed with `module`'s templates through its own endpoint (a sub-opportunity, CRM-474). */
    recordKind?: PdfRecordKind;
}

const gradient = 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)';
const gradientHover = 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)';

const baseSx = {
    background: gradient,
    color: '#fff',
    textTransform: 'none',
    fontWeight: 700,
    fontSize: '0.82rem',
    height: 36,
    boxShadow: 'none',
    '&:hover': { background: gradientHover, boxShadow: 'none' },
    '&.Mui-disabled': { background: 'var(--crm-slate-300)', color: '#fff' },
} as const;

const menuItemSx = { fontSize: '0.84rem', fontWeight: 500, color: 'var(--crm-slate-700)' } as const;
const menuTextProps = { primary: { sx: { fontSize: '0.84rem' } } } as const;

const iconButtonSx = {
    width: 30,
    height: 30,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    '&:hover': { color: 'var(--crm-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)', borderColor: 'var(--mui-palette-primary-softBorder)' },
} as const;

/**
 * The module's Print / PDF split button: preview (main action), download, print and, when there are several, the
 * template to use. Its text and tooltip are the admin's (Admin › PDF Templates › Print buttons, CRM-451). It shows
 * only once the module has an active template this record may print with: none (or all off) = no button at all.
 */
export function PdfActionsButton({ module, recordId, variant = 'split', disabled, linkedTemplateIds, recordKind = module }: PdfActionsButtonProps) {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const [open, setOpen] = useState(false);
    const templatesQuery = usePdfTemplates({ module });
    const buttonsQuery = usePrintButtons();
    const { templates, preferredId } = useMemo(() => linkedTemplateChoices(templatesQuery.data, linkedTemplateIds), [templatesQuery.data, linkedTemplateIds]);
    const { selected, select } = useSelectedPdfTemplate(module, templates, preferredId);
    const { preview, download, print, busy, toast, closeToast } = usePdfActions({ module: recordKind, recordId });
    // A record the user can only view isn't printed (CRM-489).
    const editable = useRecordEditable();

    const label = buttonsQuery.data?.[module]?.label || DEFAULT_PRINT_BUTTON_LABEL;
    const tooltip = buttonsQuery.data?.[module]?.tooltip ?? '';
    const isDisabled = Boolean(disabled || !recordId);

    const run = (fn: () => void) => () => {
        setOpen(false);
        fn();
    };
    const templateId = selected?.id;
    const busyIcon = <CircularProgress size={14} sx={{ color: 'inherit' }} />;
    const choices = templates ?? [];

    // No button while the templates load, and none at all for a module without an active template (CRM-451).
    if (!editable || !templatesQuery.isSuccess || choices.length === 0) return null;

    const trigger =
        variant === 'icon' ? (
            <Tooltip title={tooltip || label}>
                <span>
                    <IconButton
                        size="small"
                        ref={setAnchorEl}
                        aria-label={label}
                        aria-haspopup="menu"
                        aria-expanded={open}
                        disabled={isDisabled}
                        onClick={() => setOpen((o) => !o)}
                        sx={iconButtonSx}
                    >
                        {busy ? busyIcon : <PictureAsPdfOutlinedIcon sx={{ fontSize: 16 }} />}
                    </IconButton>
                </span>
            </Tooltip>
        ) : (
            <Tooltip title={tooltip}>
                <Box ref={setAnchorEl} sx={{ display: 'inline-flex' }}>
                    <Button
                        variant="contained"
                        size="small"
                        disabled={isDisabled}
                        startIcon={busy ? busyIcon : <PictureAsPdfOutlinedIcon sx={{ fontSize: 16 }} />}
                        onClick={() => preview(templateId)}
                        aria-label={`${label}${selected ? ` (${selected.name} template)` : ''}`}
                        className="crm-split-start"
                        sx={{ ...baseSx, px: 2, maxWidth: { xs: 180, sm: 260 } }}
                    >
                        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {label}
                        </Box>
                    </Button>
                    <Button
                        variant="contained"
                        size="small"
                        disabled={isDisabled}
                        aria-label="More PDF options"
                        aria-haspopup="menu"
                        aria-expanded={open}
                        onClick={() => setOpen((o) => !o)}
                        className="crm-split-end"
                        sx={{ ...baseSx, minWidth: 34, px: 0.5, borderLeft: '1px solid rgba(255,255,255,0.35)' }}
                    >
                        <KeyboardArrowDownIcon sx={{ fontSize: 20 }} />
                    </Button>
                </Box>
            </Tooltip>
        );

    return (
        <>
            {trigger}
            <Menu
                anchorEl={anchorEl}
                open={open}
                onClose={() => setOpen(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                // Detail drawers sit at z-index 1310–1400 (CommonMasterView); MUI's default 1300 would open the menu behind them.
                sx={{ zIndex: 1450 }}
                slotProps={{
                    paper: { sx: { mt: 0.5, minWidth: 250, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', boxShadow: '0 8px 24px rgba(15,23,42,0.10)' } },
                }}
            >
                <MenuItem onClick={run(() => preview(templateId))} sx={menuItemSx}>
                    <ListItemIcon sx={{ minWidth: 30 }}>
                        <OpenInNewIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />
                    </ListItemIcon>
                    <ListItemText slotProps={menuTextProps}>Preview</ListItemText>
                </MenuItem>
                <MenuItem onClick={run(() => void download(templateId))} disabled={busy !== null} sx={menuItemSx}>
                    <ListItemIcon sx={{ minWidth: 30 }}>
                        {busy === 'download' ? <CircularProgress size={16} /> : <DownloadIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />}
                    </ListItemIcon>
                    <ListItemText slotProps={menuTextProps}>Download PDF</ListItemText>
                </MenuItem>
                <MenuItem onClick={run(() => void print(templateId))} disabled={busy !== null} sx={menuItemSx}>
                    <ListItemIcon sx={{ minWidth: 30 }}>
                        {busy === 'print' ? <CircularProgress size={16} /> : <PrintIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />}
                    </ListItemIcon>
                    <ListItemText slotProps={menuTextProps}>Print</ListItemText>
                </MenuItem>
                {/* One template prints as it is; with several the user picks (no template is a module default). */}
                {choices.length > 1 && <Divider sx={{ my: 0.5 }} />}
                {choices.length > 1 && (
                    <ListSubheader sx={{ lineHeight: '28px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Template
                    </ListSubheader>
                )}
                {choices.length > 1 && choices.map((t) => {
                    const checked = t.id === templateId;
                    return (
                        <MenuItem
                            key={t.id}
                            role="menuitemradio"
                            aria-checked={checked}
                            selected={checked}
                            onClick={() => select(t.id)}
                            sx={menuItemSx}
                        >
                            <ListItemIcon sx={{ minWidth: 30 }}>
                                {checked ? <RadioButtonCheckedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} /> : <RadioButtonUncheckedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />}
                            </ListItemIcon>
                            <ListItemText slotProps={menuTextProps}>{t.name}</ListItemText>
                        </MenuItem>
                    );
                })}
            </Menu>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />
        </>
    );
}

export default PdfActionsButton;
