'use client';

import { useEffect, useId, useRef, type FormEvent, type ReactNode, type RefObject } from 'react';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, type DialogProps } from '@mui/material';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { dash, focusRing, tint, type, type Sx } from '../../kit/dash';

export interface DialogFrameProps {
    title: string;
    /** Beside the title: a small note, a search box. */
    aside?: ReactNode;
    children: ReactNode;
    /** What went wrong: one line above the buttons. The dialog stays open with what was typed. */
    error?: string | null;
    /** What the primary button does, and what it says while it is at it. */
    action: string;
    doing: string;
    busy: boolean;
    /** There is nothing to save yet. */
    idle?: boolean;
    /** It only asks whether to go on: the focus starts on Cancel. */
    confirm?: boolean;
    /** What is done can't be undone: a red button. */
    danger?: boolean;
    /** Something was typed. Escape or a press beside the dialog then goes to Cancel first instead of throwing it away. */
    typed?: boolean;
    width?: number;
    onSubmit: () => void;
    onClose: () => void;
}

/** The room at the dialog's sides; what runs from edge to edge takes it back. */
const DIALOG_SIDE = { xs: '16px', sm: '24px' } as const;

const buttonSx: Sx = { minHeight: 36, px: '16px', '@media (pointer: coarse)': { minHeight: 40 }, ...focusRing };
const dangerSx = { ...primaryButtonSx, background: 'var(--crm-fill-red-700)', '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' } } as const;

/** Every dialog of the saved dashboards: title, a content that scrolls, what went wrong, Cancel and the one thing it does. Enter in a field does it. */
export function DialogFrame({ title, aside, children, error, action, doing, busy, idle = false, confirm = false, danger = false, typed = false, width = 480, onSubmit, onClose }: DialogFrameProps) {
    const cancel = useRef<HTMLButtonElement>(null);
    const contentId = useId();

    const leave: DialogProps['onClose'] = (_event, reason) => {
        if (busy) return;
        if (typed && (reason === 'backdropClick' || document.activeElement !== cancel.current)) cancel.current?.focus();
        else onClose();
    };
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!busy && !idle) onSubmit();
    };

    return (
        <Dialog
            open
            onClose={leave}
            role={confirm ? 'alertdialog' : 'dialog'}
            aria-describedby={confirm ? contentId : undefined}
            maxWidth={false}
            fullWidth
            slotProps={{ paper: { sx: { maxWidth: width, borderRadius: '16px', backgroundImage: 'none', boxShadow: dash.shadowPop } } }}
        >
            <Box component="form" noValidate onSubmit={submit} sx={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', px: DIALOG_SIDE, pt: { xs: '16px', sm: '20px' }, pb: '10px' }}>
                    <DialogTitle sx={{ ...type.title, fontSize: '1rem', p: 0, flex: '0 1 auto', minWidth: 0, overflowWrap: 'anywhere' }}>{title}</DialogTitle>
                    {aside}
                </Box>
                <DialogContent id={contentId} sx={{ px: DIALOG_SIDE, py: 0 }}>
                    {children}
                </DialogContent>
                {error && (
                    <Box role="alert" sx={{ mx: DIALOG_SIDE, mt: '12px', px: '12px', py: '9px', display: 'flex', gap: '8px', borderRadius: '10px', ...type.label, color: dash.ink, overflowWrap: 'anywhere', backgroundColor: tint(dash.bad, 9) }}>
                        <ErrorOutlineIcon aria-hidden sx={{ fontSize: 18, flexShrink: 0, color: dash.badText }} />
                        {error}
                    </Box>
                )}
                {confirm && <FocusFirst on={cancel} />}
                <DialogActions disableSpacing sx={{ px: DIALOG_SIDE, pt: '16px', pb: { xs: '16px', sm: '20px' }, gap: '8px' }}>
                    <Button ref={cancel} focusRipple={false} onClick={onClose} disabled={busy} variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSx }}>
                        Cancel
                    </Button>
                    <Button type="submit" focusRipple={false} disabled={busy || idle} variant="contained" sx={{ ...(danger ? dangerSx : primaryButtonSx), ...buttonSx }}>
                        {busy ? doing : action}
                    </Button>
                </DialogActions>
            </Box>
        </Dialog>
    );
}

/** Moves the focus once the dialog stands: `autoFocus` comes too early, the menu it was opened from still takes the focus back. */
function FocusFirst({ on }: { on: RefObject<HTMLElement | null> }) {
    useEffect(() => on.current?.focus(), [on]);
    return null;
}
