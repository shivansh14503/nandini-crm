'use client';

import React from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { RaisedLayer } from '@/components/common/RaisedLayer';
import { getModuleColor, type ModuleKey } from '@/theme/moduleColors';

/** Brand gradient with its own hover gradient (CLAUDE.md §2.D). */
const primaryButtonSx = {
    textTransform: 'none',
    fontWeight: 700,
    fontSize: '0.85rem',
    height: 40,
    px: 2.4,
    borderRadius: '8px',
    color: '#ffffff',
    boxShadow: 'none',
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    '&:hover': {
        background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
        boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)',
    },
} as const;

const outlinedButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.85rem',
    height: 40,
    px: 2,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

const headerButtonSx = {
    width: 40,
    height: 40,
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '8px',
    color: 'var(--mui-palette-text-secondary)',
} as const;

/** A button of the quick create header, beside Close (the activity dialog's "Open the full form"). */
export function QuickCreateHeaderButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <Tooltip title={title}>
            <IconButton
                onClick={onClick}
                aria-label={title}
                sx={{
                    ...headerButtonSx,
                    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                }}
            >
                {children}
            </IconButton>
        </Tooltip>
    );
}

interface QuickCreateDialogProps {
    open: boolean;
    onClose: () => void;
    /** The dialog's width on tablets and larger screens. */
    maxWidth: 'sm' | 'md';
    /** The dialog's content (a `QuickCreateFrame`), mounted per opening so each opening starts from its own values. */
    children: React.ReactNode;
}

/** The dialog of a quick create: a record form's fields in a compact dialog, full screen on phones. */
export function QuickCreateDialog({ open, onClose, maxWidth, children }: QuickCreateDialogProps) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
    return (
        <RaisedLayer>
            <Dialog
                open={open}
                onClose={onClose}
                fullScreen={fullScreen}
                fullWidth
                maxWidth={maxWidth}
                scroll="paper"
                slotProps={{
                    paper: {
                        sx: {
                            backgroundColor: 'var(--mui-palette-background-paper)',
                            backgroundImage: 'none',
                            borderRadius: fullScreen ? 0 : '14px',
                            border: fullScreen ? 'none' : '1px solid var(--mui-palette-border-main)',
                        },
                    },
                }}
            >
                {open && children}
            </Dialog>
        </RaisedLayer>
    );
}

interface QuickCreateFrameProps {
    /** The module being created: tints the header (CLAUDE.md §5). */
    module: ModuleKey;
    icon: React.ReactNode;
    title: React.ReactNode;
    subtitle: React.ReactNode;
    /** A `QuickCreateHeaderButton` shown before Close. */
    headerAction?: React.ReactNode;
    onClose: () => void;
    onSave: () => void;
    saving: boolean;
    saveLabel: string;
    /** The form's fields. */
    children: React.ReactNode;
}

/** What a quick create dialog shows: the module-tinted header, the fields, then Cancel and Save. */
export function QuickCreateFrame({ module, icon, title, subtitle, headerAction, onClose, onSave, saving, saveLabel, children }: QuickCreateFrameProps) {
    const color = getModuleColor(module);
    return (
        <>
            <DialogTitle
                component="div"
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.25,
                    py: 1.75,
                    px: { xs: 2, sm: 3 },
                    borderBottom: '1px solid var(--mui-palette-border-light)',
                    borderTop: `3px solid ${color.main}`,
                    background: `linear-gradient(180deg, ${color.soft} 0%, transparent 100%)`,
                }}
            >
                <Box
                    sx={{
                        width: 36,
                        height: 36,
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: color.soft,
                        border: `1px solid ${color.border}`,
                        color: color.main,
                        flexShrink: 0,
                    }}
                >
                    {icon}
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography noWrap sx={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        {title}
                    </Typography>
                    <Typography noWrap sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {subtitle}
                    </Typography>
                </Box>
                {headerAction}
                <Tooltip title="Close">
                    <IconButton
                        onClick={onClose}
                        aria-label="Close"
                        sx={{
                            ...headerButtonSx,
                            '&:hover': {
                                color: 'var(--mui-palette-error-main)',
                                backgroundColor: 'var(--mui-palette-error-soft)',
                                borderColor: 'var(--mui-palette-error-softBorder)',
                            },
                        }}
                    >
                        <CloseIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </Tooltip>
            </DialogTitle>
            <DialogContent sx={{ px: { xs: 2, sm: 3 }, pt: '20px !important', pb: 2 }}>{children}</DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, borderTop: '1px solid var(--mui-palette-border-light)', flexWrap: 'wrap' }}>
                <Button onClick={onClose} sx={outlinedButtonSx}>
                    Cancel
                </Button>
                <Button onClick={onSave} disabled={saving} variant="contained" sx={primaryButtonSx}>
                    {saving ? 'Saving...' : saveLabel}
                </Button>
            </DialogActions>
        </>
    );
}
