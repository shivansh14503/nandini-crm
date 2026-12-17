'use client';

import React from 'react';
import { Box, Button, CircularProgress, Tooltip, type SxProps, type Theme } from '@mui/material';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';

/** Action buttons: 40 px tall (touch target), side by side and full width on phones. */
export const saveActionButtonSx = { minHeight: 40, whiteSpace: 'nowrap', flex: { xs: 1, sm: 'none' } } as const;

export interface SaveActionsReset {
    onClick: () => void;
    /** Default "Reset to built-in". */
    label?: string;
    disabled?: boolean;
    /** Shown on hover, e.g. what the reset brings back. */
    tooltip?: string;
}

export interface SaveActionsProps {
    /** Not needed with `saveType="submit"` (the form's submit saves). */
    onSave?: () => void;
    /** Leave out for a bar with no Cancel (nothing to take back). */
    onCancel?: () => void;
    saving?: boolean;
    /** Default "Save changes"; shows "Saving…" while `saving`. */
    saveLabel?: string;
    cancelLabel?: string;
    saveDisabled?: boolean;
    /** Why Save is off although there are changes (shown as its tooltip), or null. */
    saveDisabledReason?: string | null;
    cancelDisabled?: boolean;
    /** Reset to the built-in value: the first button of the group. */
    reset?: SaveActionsReset;
    /** Other secondary buttons (Preview, Send test…), placed before Cancel. */
    extra?: React.ReactNode;
    /** `submit` when the bar sits inside a <form> that saves on submit. */
    saveType?: 'button' | 'submit';
    sx?: SxProps<Theme>;
}

/**
 * The one Save / Cancel group of the app (CRM-587): always right-aligned, also once it wraps below a header's text,
 * in the order Reset → other secondary actions → Cancel → the primary Save last. Buttons are 40 px tall and share the
 * row on phones. Use it in a page header (`AdminPageHeader` actions) when the page saves as a whole, or at the bottom
 * of a card that saves on its own.
 */
export function SaveActions({
    onSave,
    onCancel,
    saving = false,
    saveLabel = 'Save changes',
    cancelLabel = 'Cancel',
    saveDisabled = false,
    saveDisabledReason,
    cancelDisabled = false,
    reset,
    extra,
    saveType = 'button',
    sx,
}: SaveActionsProps) {
    const resetButton = reset && (
        <Button
            variant="outlined"
            startIcon={<RestartAltRoundedIcon sx={{ fontSize: 16 }} />}
            onClick={reset.onClick}
            disabled={saving || reset.disabled}
            sx={{ ...secondaryButtonSx, ...saveActionButtonSx, flex: { xs: '1 1 100%', sm: 'none' } }}
        >
            {reset.label ?? 'Reset to built-in'}
        </Button>
    );
    const saveOff = saving || saveDisabled || Boolean(saveDisabledReason);
    return (
        <Box
            role="group"
            aria-label="Save actions"
            sx={[
                { display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'flex-end', alignItems: 'center', ml: 'auto', minWidth: 0, width: { xs: '100%', sm: 'auto' } },
                ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
            ]}
        >
            {resetButton &&
                (reset?.tooltip ? (
                    <Tooltip title={reset.tooltip} arrow>
                        <Box component="span" sx={{ display: 'flex', flex: { xs: '1 1 100%', sm: 'none' } }}>
                            {resetButton}
                        </Box>
                    </Tooltip>
                ) : (
                    resetButton
                ))}
            {extra}
            {onCancel && (
                <Button variant="outlined" onClick={onCancel} disabled={saving || cancelDisabled} sx={{ ...secondaryButtonSx, ...saveActionButtonSx }}>
                    {cancelLabel}
                </Button>
            )}
            <Tooltip title={!saving && saveDisabledReason ? saveDisabledReason : ''} arrow>
                <Box component="span" sx={{ display: 'flex', flex: { xs: 1, sm: 'none' } }}>
                    <Button
                        type={saveType}
                        variant="contained"
                        onClick={saveType === 'submit' ? undefined : onSave}
                        disabled={saveOff}
                        startIcon={saving ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : undefined}
                        sx={{ ...primaryButtonSx, ...saveActionButtonSx, color: '#ffffff', flex: 1 }}
                    >
                        {saving ? 'Saving…' : saveLabel}
                    </Button>
                </Box>
            </Tooltip>
        </Box>
    );
}
